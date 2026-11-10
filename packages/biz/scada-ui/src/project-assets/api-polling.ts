import request from '../host/request'
import { evaluateApiBinding } from '../graphics/api-value.mjs'
import { run } from '../runtime/script.mjs'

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
}

export type ApiBindings = Record<string, ApiBinding>

type ApiResponse =
  | { ok: true; body: string }
  | { ok: false; message: string }

/** 单个图元的取值脚本上限，与 scene.mjs 的校验常量一致。 */
const SCRIPT_MAX_STEPS = 20000

/**
 * 接口取值：同一份接口资产在多个图元上只请求一次，再按各自的取值配置取数。
 * 请求走已有的 HTTP_REQUEST 动作（后端白名单/超时/凭据都在那里），前端不直连业务接口。
 *
 * 取值方式二选一：
 * - `path`：`data.trend[0].value` 这类点/下标访问，只读、零执行风险；
 * - `script`：遍历、求和、拼字符串时写一段 VB 风格取值脚本，跑在沙箱解释器里。
 * 两者都给时用脚本，因为脚本能表达 path 的全部能力。
 */
export async function fetchApiValues(
  projectId: string,
  bindings: ApiBindings
): Promise<Record<string, ApiNodeValue>> {
  const codes = [...new Set(Object.values(bindings).map((item) => item.code))]
  const responses = await Promise.all(
    codes.map(async (code): Promise<[string, ApiResponse]> => {
      try {
        const result = await request.post<{ output?: { status: number; body: string } }>({
          url: '/iot/scada-asset/actions',
          params: { projectId },
          data: { type: 'HTTP_REQUEST', apiKey: code, value: {} },
          timeout: 15000
        })
        const body = result?.output?.body
        return [code, { ok: true, body: typeof body === 'string' ? body : '' }]
      } catch (cause) {
        return [code, { ok: false, message: cause instanceof Error ? cause.message : String(cause) }]
      }
    })
  )
  const byCode = new Map(responses)
  const parsed = new Map<string, { data?: unknown; text: string }>()
  const now = Date.now()
  const values: Record<string, ApiNodeValue> = {}
  for (const [nodeId, binding] of Object.entries(bindings)) {
    const response = byCode.get(binding.code)
    if (!response) continue
    if (!response.ok) {
      values[nodeId] = { value: undefined, sampledAt: now, error: response.message }
      continue
    }
    if (!parsed.has(binding.code)) {
      try {
        parsed.set(binding.code, {
          // 同一份响应体会被多个图元的脚本共享：冻结后脚本只能读，
          // 一个节点的赋值不会悄悄改掉另一个节点的输入。
          data: response.body ? deepFreeze(JSON.parse(response.body)) : undefined,
          text: response.body
        })
      } catch (cause) {
        parsed.set(binding.code, { data: undefined, text: response.body })
        values[nodeId] = {
          value: undefined,
          sampledAt: now,
          error: '接口响应不是 JSON：' + (cause instanceof Error ? cause.message : String(cause))
        }
        continue
      }
    }
    const body = parsed.get(binding.code)!
    try {
      values[nodeId] = evaluateBinding(binding, body.data, body.text, now)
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
  now = Date.now()
): ApiNodeValue {
  const result = evaluateApiBinding(binding, data, text, run, { maxSteps: SCRIPT_MAX_STEPS })
  return {
    value: result.value,
    sampledAt: now,
    ...(result.variables ? { variables: result.variables } : {})
  }
}
