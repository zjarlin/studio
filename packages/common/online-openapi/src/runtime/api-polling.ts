import { evaluateApiBinding, logicBindingData } from '../api-value.mjs'
import type { ApiInvocation } from '../types'

/** 一个图元按接口取值后的读数：与点位读数同一套新鲜度语义。 */
export interface ApiNodeValue {
  value: unknown
  sampledAt: number
  error?: string
  /** 取值脚本产出的派生变量；模板/HTML 图元以变量名引用。 */
  variables?: Record<string, unknown>
}

/** 接口取值的配置：`path` 取标量，`script` 需要遍历/聚合时使用（脚本优先）。 */
export interface ApiBinding {
  code: string
  path?: string
  script?: string
  /**
   * 接口资产声明的调用逻辑（TypeScript 源码）。宿主从资产内容里取出来放进绑定：
   * 逻辑先跑一次，产出的变量表就是本节点 `path` / `script` 的数据源。
   */
  logic?: string
}

export type ApiBindings = Record<string, ApiBinding>

/** 宿主注入的调用端口：包只负责取数与归一，请求发送与鉴权留在宿主。 */
export interface ApiInvokePort {
  invoke(code: string, variables: Record<string, unknown>): Promise<ApiInvocation | undefined>
}

/**
 * 宿主注入的取值脚本解释器；包不绑定任何具体脚本引擎。
 *
 * `sandbox` / `options` 是**透传**给宿主解释器的值，包自己不读：声明成 `unknown`
 * 才能同时容纳各宿主的沙箱形状（组态宿主是 `ScriptSandbox`）。
 */
export type ApiScriptRun = (
  source: string,
  sandbox?: unknown,
  options?: unknown
) => { variables?: Record<string, unknown> } | undefined

export interface ApiScriptPort {
  run: ApiScriptRun
}

/** 单个图元取值脚本的默认步数上限，与画布侧校验常量一致。 */
const SCRIPT_MAX_STEPS = 20000

/** 宿主注入的调用逻辑执行器：编译在保存侧，运行在沙箱里。 */
export interface ApiLogicPort {
  /** 跑一次逻辑，产出变量表；`input` 是该接口的响应体与占位符变量。 */
  run(
    source: string,
    input: { data: unknown; body: string; vars: Record<string, unknown> },
    options?: { signal?: AbortSignal }
  ): Promise<{ variables: Record<string, unknown>; logs?: string[] }>
}

export interface ApiPollingIo {
  invoke: (code: string, variables: Record<string, unknown>) => Promise<ApiInvocation | undefined>
  run: ApiScriptRun
  maxSteps?: number
  /** 可选：绑定的接口声明了调用逻辑时必需；没注入就按「宿主不支持」报错，不静默降级。 */
  logic?: ApiLogicPort
}

/**
 * 接口取值：同一份接口资产在多个图元上只请求一次，再按各自的取值配置取数。
 * 请求走宿主注入的端口（后端白名单/超时/凭据都在那里），前端不直连业务接口。
 *
 * 三层，按顺序叠加：
 * - 响应体：`io.invoke` 拿到的 JSON，同一份资产只请求一次；
 * - 调用逻辑（可选）：接口资产里写的 TypeScript 在沙箱里跑一遍，产出变量表，
 *   它就是本节点的数据源（节点上的 `path` 从变量表读）；不注入端口就按「宿主不支持」报错；
 * - 取值方式二选一：`path`（`data.trend[0].value` 这类点/下标访问，只读零风险）或
 *   `script`（遍历、求和、拼字符串时写一段取值脚本）。两者都给时用脚本，脚本能表达 path 的全部能力。
 */
export async function fetchApiValues(
  bindings: ApiBindings,
  io: ApiPollingIo
): Promise<Record<string, ApiNodeValue>> {
  const codes = [...new Set(Object.values(bindings).map((item) => item.code))]
  const responses = new Map(
    await Promise.all(
      codes.map(async (code): Promise<[string, { ok: true; body: string } | { ok: false; message: string }]> => {
        try {
          const result = await io.invoke(code, {})
          return [code, { ok: true, body: typeof result?.body === 'string' ? result.body : '' }]
        } catch (cause) {
          return [code, { ok: false, message: cause instanceof Error ? cause.message : String(cause) }]
        }
      })
    )
  )
  // 解析结果连失败一起缓存：同一个坏响应挂多个图元时，报的是同一条原因，
  // 而不是第一个节点说「不是 JSON」、其余节点说「缺少字段路径」。
  const parsed = new Map<string, ParsedBody>()
  for (const [code, response] of responses) {
    if (!response.ok) {
      parsed.set(code, { ok: false, message: response.message })
      continue
    }
    try {
      parsed.set(code, {
        ok: true,
        // 同一份响应体会被多个图元的脚本共享：冻结后脚本只能读，
        // 一个节点的赋值不会悄悄改掉另一个节点的输入。
        data: response.body ? deepFreeze(JSON.parse(response.body)) : undefined,
        text: response.body
      })
    } catch (cause) {
      parsed.set(code, {
        ok: false,
        message: '接口响应不是 JSON：' + (cause instanceof Error ? cause.message : String(cause))
      })
    }
  }
  // 逻辑按「接口 + 源码」去重，且在进入节点循环前统一起跑：同一份逻辑被多个图元挂着
  // 只执行一次（它里面的链式调用也只发一遍），不同逻辑之间仍然并行。
  const logic = new Map<string, Promise<LogicOutcome>>()
  for (const binding of Object.values(bindings)) {
    const source = typeof binding.logic === 'string' ? binding.logic.trim() : ''
    if (!source) continue
    const key = `${binding.code}\u0000${source}`
    if (!logic.has(key)) logic.set(key, executeLogic(binding.code, source, parsed, io))
  }
  const now = Date.now()
  const values: Record<string, ApiNodeValue> = {}
  for (const [nodeId, binding] of Object.entries(bindings)) {
    const body = parsed.get(binding.code)
    if (!body) continue
    if (!body.ok) {
      values[nodeId] = { value: undefined, sampledAt: now, error: body.message }
      continue
    }
    let data = body.data
    const source = typeof binding.logic === 'string' ? binding.logic.trim() : ''
    if (source) {
      const outcome = await logic.get(`${binding.code}\u0000${source}`)!
      if (!outcome.ok) {
        // 逻辑错误按节点报：节点上的 path 指向的变量根本不存在，静默给 undefined 更糟。
        values[nodeId] = { value: undefined, sampledAt: now, error: outcome.message }
        continue
      }
      data = outcome.data
    }
    try {
      values[nodeId] = evaluateBinding(binding, data, body.text, io.run, now, {
        maxSteps: io.maxSteps ?? SCRIPT_MAX_STEPS
      })
    } catch (cause) {
      // 脚本错误按该节点报错，不让一份坏配置打断整屏轮询。
      values[nodeId] = {
        value: undefined,
        sampledAt: now,
        error: cause instanceof Error ? cause.message : String(cause)
      }
    }
  }
  return values
}

/** 一次取值里响应体的解析结果：失败也缓存，节点循环按同一份结果报错。 */
type ParsedBody = { ok: true; data?: unknown; text: string } | { ok: false; message: string }

/** 调用逻辑的结果：失败带原因，成功带变量表（已经换成节点取值的数据源）。 */
type LogicOutcome = { ok: true; data: unknown } | { ok: false; message: string }

/**
 * 跑一次调用逻辑（TypeScript 在宿主沙箱里执行，本包只给规则）。
 * 宿主没注入端口就直说「不支持」：悄悄退回读响应体会让所有节点取值都是错的，还不报错。
 */
async function executeLogic(
  code: string,
  source: string,
  parsed: Map<string, ParsedBody>,
  io: ApiPollingIo
): Promise<LogicOutcome> {
  const port = io.logic
  if (!port) return { ok: false, message: '当前宿主不支持接口调用逻辑' }
  const body = parsed.get(code)
  if (!body?.ok) return { ok: false, message: body?.message ?? '接口响应不可用' }
  try {
    const result = await port.run(source, { data: body.data, body: body.text, vars: {} })
    // 冻结后再交给各节点的 path/script：同一份变量表被多个图元共享，谁都不能改别人的输入。
    return { ok: true, data: deepFreeze(logicBindingData(result?.variables)) }
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : String(cause) }
  }
}

/** 递归冻结接口响应：脚本可读不可写，避免节点之间互相污染。 */
function deepFreeze(value: unknown, seen = new Set<object>()): unknown {
  if (!value || typeof value !== 'object' || seen.has(value as object)) return value
  seen.add(value as object)
  for (const item of Object.values(value as Record<string, unknown>)) deepFreeze(item, seen)
  return Object.freeze(value)
}

/**
 * 单条取值配置 → 读数；导出供测试直接验证，不必走网络。
 * 「脚本优先 / 路径兜底 / 缺配置报错」的规则在 api-value.mjs 只有一份实现。
 */
export function evaluateBinding(
  binding: ApiBinding,
  data: unknown,
  text: string,
  run: ApiScriptRun,
  now = Date.now(),
  options: { maxSteps?: number } = {}
): ApiNodeValue {
  const result = evaluateApiBinding(binding, data, text, run, options)
  return {
    value: result.value,
    sampledAt: now,
    ...(result.variables ? { variables: result.variables } : {})
  }
}
