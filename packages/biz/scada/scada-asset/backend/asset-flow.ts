/**
 * 流程编排的租户内执行器：`POST /flows/{code}/run`。
 *
 * 对应 Kotlin `ScadaFlowService.kt:28` 的 `run()`、`:167` 的 `runScript()`、
 * `:117` 起的 `executeNode()`。
 *
 * ## 这一步为什么能落（而 `/actions` 里的 `WRITE_DEVICE` 不能）
 *
 * 十一类节点里九类**不碰设备会话**：
 *
 * | 节点 | 这一层 |
 * | --- | --- |
 * | `INJECT` | 写一个流程变量 + 一个输出 |
 * | `INTERVAL` | 触发器，本身不做事（周期由前端/调度决定） |
 * | `CONDITION` | 表达式 → `true` / `false` 两个出口 |
 * | `FUNCTION` | 表达式 → 一个变量 |
 * | `DELAY` | `setTimeout`，`0..60000` 毫秒 |
 * | `LOG` | 一条运行日志 |
 * | `WS_OUT` | 把变量搬进输出 |
 * | `SCREEN_ACTION` | 触发器，本身不做事（画面动作由前端发起） |
 * | `SCRIPT` | 调共享解释器（`script.mjs` 的 `run()`），与脚本页同源 |
 * | `DEVICE_READ` / `DEVICE_WRITE` | **400**：要 `DeviceSessionRegistry` 租一条真连接 |
 *
 * 所以 `POST /flows/{code}/run` 从 `SCADA_PAGE_RESERVED` 移出来。剩下两类设备节点
 * 回显式 400 而不是「悄悄返回 0」—— 后者会让一条本该读 PLC 的流程报「执行成功」。
 *
 * ## 不起 Node 子进程
 *
 * 与 `asset-preview.ts` 同一条理由：JVM 侧必须起子进程（Kotlin 没有 JS 运行时），
 * 而 TS 宿主自己就是 Bun。`runner.mjs` 的 `script` 动作被**逐句**搬进
 * `executeScript()`（约 40 行），调的是 `analyzeAssetReferences` /
 * `evaluateAssets` / `functionDefinitions` / `run` —— 与子进程里跑的是同一批函数。
 *
 * `runner.mjs` 那层薄壳存在的理由是进程边界，不是算法；而它的 `script` 分支里
 * 有一段「沿引用图把依赖位号补进 `required`」的循环，那是**语义**不是胶水，
 * 所以照抄（漏了它，脚本里引用的位号就不会被求值，读到的是 `undefined`）。
 *
 * ## `DELAY` 真的会等
 *
 * Kotlin 是 `delay(millis)`（协程、不占线程），这里是 `setTimeout`（同样不占线程，
 * 但**占着这条请求**）。照抄上限 `0..60000`：流程里写 `30000` 就是等 30 秒，
 * 前端那侧的超时必须自己配够 —— 悄悄截短会让「先开后关」这类时序流程失效，
 * 而那是 `DELAY` 节点唯一的存在理由。
 *
 * ## 两个「不存在」的文案不同
 *
 * | 端点 | 找不到流程 | 原因 |
 * | --- | --- | --- |
 * | `GET /flows/{code}` | 404 `流程不存在：X` | `NotFoundException` |
 * | `POST /flows/{code}/run` | **400** `流程不存在：X` | `ValidationException`（Kotlin 就是这么写的） |
 *
 * 照抄。改成 404 会让「标识写错」与「这条端点不存在」在前端看来一样。
 */
import { inject, resolveService, Single } from '@zjarlin/cordis-ext/backend'
import {
  platformError,
  visitTenantIdOf,
  type HttpContext,
} from '@zjarlin/platform-http/shared'
import {
  analyzeAssetReferences,
  evaluateAssets,
  functionDefinitions,
  scriptReferences,
} from '@zjarlin/scada-evaluator/assets.mjs'
import { run as runScriptSource } from '@zjarlin/scada-evaluator/script.mjs'
import type {
  ScadaAssetView,
  ScadaFlowRunLog,
  ScadaFlowRunView,
} from '../shared/index.ts'
import { evaluateFlowBoolean, evaluateFlowExpression } from './asset-flow-expression.ts'
import { ScadaAssetService } from './asset-service.ts'
import { TELEMETRY_LATEST, type ScadaTelemetryLatest } from './asset-preview.ts'

/** `DELAY` 的毫秒上限（Kotlin `coerceIn(0, 60_000)`）。 */
const DELAY_MAXIMUM = 60_000

/** 一个流程节点的原始形状（`content.nodes` 的元素）。 */
type FlowNode = Readonly<Record<string, unknown>>

/** 一条流程连线的原始形状（`content.connections` 的元素）。 */
type FlowConnection = Readonly<Record<string, unknown>>

/**
 * 流程执行服务（Kotlin `ScadaFlowService`）。
 *
 * 只注入 `ScadaAssetService`：读库、权限、快照全在那一侧。遥测端口
 * （{@link TELEMETRY_LATEST}）**调用期解析** —— 与 `ScadaPreviewService` 同一条
 * 理由（构造注入会让 `getAll(ApiController)` 在端口缺席时整体抛出）。
 *
 * 设备会话与 HTTP 网关**不注入端口**：绑一个永远不存在的端口会让「这个宿主缺什么」
 * 从一句 400 变成一次启动期异常。
 */
@Single()
export class ScadaFlowService {
  constructor(@inject(ScadaAssetService) private readonly assets: ScadaAssetService) {}

  private get telemetry(): ScadaTelemetryLatest | undefined {
    return resolveService(TELEMETRY_LATEST)
  }

  /**
   * `POST /flows/{code}/run`：读已保存的流程，在进程内解释执行一遍。
   *
   * 七步，**次序即语义**：
   *
   * | 步 | 做什么 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `requireWriteAccess`（工程权限） | 先于一切：流程可能写入设备，普通查看者不该触发 |
   * | 2 | `state()` 读本租户资产 | 含全局图元目录（不影响结果，但与 `/state` 同一次读） |
   * | 3 | 按 `kind === 'FLOW' && code === code` 找 | 找不到是 **400**（见文件头） |
   * | 4 | `nodes` / `connections` 收成 `mapNotNull { as? Map }` | 非对象元素**静默丢弃**，不是报错 |
   * | 5 | `nodesById` 只收 `nodeId` 是字符串的 | 没有标识的节点不可达，也就永远不会被执行 |
   * | 6 | 根 = 「没有任何入边」的节点，按**节点表顺序**逐个 `visit` | 顺序影响日志顺序与副作用顺序 |
   * | 7 | 返回 `{flowKey, state:'COMPLETED', outputs, logs}` | `state` 恒 `COMPLETED`：失败一律抛异常 |
   *
   * `visited` 是「已执行过」而不是「在栈上」：菱形依赖里同一个节点只执行一次
   * （与 `validateFlowContent()` 的环检测用**不同**的标记 —— 那边是「在栈上才报环」）。
   */
  async run(context: HttpContext, flowCode: string, input: Readonly<Record<string, unknown>>): Promise<ScadaFlowRunView> {
    this.assets.requireWriteAccess(context)
    const state = await this.assets.state(context)
    const asset = state.assets.find((item) => item.kind === 'FLOW' && item.code === flowCode)
    if (asset === undefined) {
      throw platformError('validation', `流程不存在：${flowCode}`)
    }
    const nodes = recordsOf(asset.content.nodes)
    const connections = recordsOf(asset.content.connections)
    const nodesById = new Map<string, FlowNode>()
    for (const node of nodes) {
      const nodeId = node.nodeId
      if (typeof nodeId === 'string') {
        // 后写覆盖前写（Kotlin `toMap()` 同语义）：重复标识在保存侧已被唯一性判据挡住，
        // 能进库的重复只来自手改数据 —— 用「最后一个」而不是「第一个」与 Kotlin 一致。
        nodesById.set(nodeId, node)
      }
    }

    const values: Record<string, unknown> = { ...input }
    const outputs: Record<string, unknown> = {}
    const logs: ScadaFlowRunLog[] = []
    const visited = new Set<string>()
    const tenantId = visitTenantIdOf(context)

    const visit = async (nodeId: string): Promise<void> => {
      if (visited.has(nodeId)) return
      visited.add(nodeId)
      const node = nodesById.get(nodeId)
      if (node === undefined) return
      const type = typeof node.type === 'string' ? node.type : null
      // 没有 `type` 的节点**静默跳过**（Kotlin `?: return`）：它不是「未知类型」，
      // 而是「这条节点没有类型字段」，保存侧的判据保证它进不了库。
      if (type === null) return
      const config = isRecord(node.config) ? node.config : {}
      // 日志里的节点名取 `name`，缺省用标识（Kotlin `node["name"] ?: nodeId`）。
      const label = node.name === undefined || node.name === null ? nodeId : String(node.name)
      logs.push({ nodeId, level: 'DEBUG', message: `执行节点 ${label}` })
      const nextPort = await this.executeNode(
        nodeId,
        type,
        config,
        values,
        outputs,
        logs,
        state.assets,
        tenantId,
      )
      for (const connection of connections) {
        if (connection.fromNodeId === nodeId && connection.fromPort === nextPort) {
          const to = connection.toNodeId
          if (typeof to === 'string') {
            await visit(to)
          }
        }
      }
    }

    for (const node of nodesById.values()) {
      const nodeId = node.nodeId as string
      // 根判据是 `connections.none { it.toNodeId == id }`：**任何**连线的终点都算入边，
      // 不看端口。一条指向不存在节点的连线（手改数据）仍会让它的终点不算根 ——
      // 照抄，因为「图里有悬空连线」本该在保存时被 `流程连线端点不存在` 挡住。
      const hasIncoming = connections.some((connection) => connection.toNodeId === nodeId)
      if (!hasIncoming) {
        await visit(nodeId)
      }
    }
    return { flowKey: flowCode, state: 'COMPLETED', outputs, logs }
  }

  /**
   * 脚本资产的独立入口（Kotlin `runScript()`，`:167`）—— `/actions` 的 `RUN_SCRIPT` 用它。
   *
   * 与 {@link run} 的两处差别：
   *
   * 1. **权限也是写侧**：`assets.authorize(write = true)`。脚本能改设备、能算任何东西，
   *    让查看者触发它等于给了一个任意执行入口。
   * 2. **`input` 是调用方给的变量表**（不是流程变量）：`RUN_SCRIPT` 只带一个
   *    `{ value }`，脚本读 `value` 就能拿到画面动作传来的那个值。
   */
  async runScript(scriptCode: string, input: Readonly<Record<string, unknown>>, context: HttpContext): Promise<unknown> {
    this.assets.requireWriteAccess(context)
    const state = await this.assets.state(context)
    return this.executeScript(state.assets, scriptCode, input, visitTenantIdOf(context))
  }

  /**
   * 一个节点 → 下一个端口名。
   *
   * 九个分支的文案与返回值逐字照抄 Kotlin `executeNode()`。三处容易漏：
   *
   * 1. **`INJECT` 的 `variable` 走 `?.toString()`**：写成 `typeof === 'string'` 会让
   *    `variable: 5` 这种手改数据静默不注入，而 Kotlin 会写成 `"5"`。
   * 2. **`FUNCTION` 的 `output` 缺省是 `"value"`**（不是 `"out"`，也不是节点标识）。
   * 3. **`CONDITION` / `FUNCTION` 缺 `expression` 是 400**，不是「当作假/零」：
   *    一个没有表达式的条件节点会让流程永远走 `false` 支，而用户以为它在工作。
   */
  private async executeNode(
    nodeId: string,
    type: string,
    config: Readonly<Record<string, unknown>>,
    values: Record<string, unknown>,
    outputs: Record<string, unknown>,
    logs: ScadaFlowRunLog[],
    assets: readonly ScadaAssetView[],
    tenantId: number | null,
  ): Promise<string> {
    switch (type) {
      case 'INJECT': {
        const variable = textOf(config.variable)
        // `!variable.isNullOrBlank()`：空白（含空串）**不注入**，与 `textOf` 的
        // 「空串原样保留」并不矛盾 —— Kotlin 那一句本来就是判空白，不是判 null。
        if (variable !== null && variable.trim().length > 0) {
          // `config["value"]` 原样（可能是 `null`）：Kotlin 的 `values[variable] = value`
          // 会在变量表里写一个 `null`，而后续 `parseIdentifier()` 把 `null` 当未知变量 ——
          // 于是「注入一个 null 再用它」得到 `表达式引用了未知变量：X`。照抄。
          values[variable] = config.value ?? null
          outputs[variable] = config.value ?? null
        }
        return 'out'
      }
      case 'INTERVAL':
        // 周期触发由调度方负责；这个节点在「跑一遍」的语义里什么都不做。
        return 'out'
      case 'CONDITION': {
        const expression = textOf(config.expression)
        if (expression === null) {
          throw platformError('validation', '条件节点缺少表达式')
        }
        return evaluateFlowBoolean(expression, values) ? 'true' : 'false'
      }
      case 'FUNCTION': {
        const expression = textOf(config.expression)
        if (expression === null) {
          throw platformError('validation', '函数节点缺少表达式')
        }
        const variable = textOf(config.output) ?? 'value'
        const value = evaluateFlowExpression(expression, values)
        values[variable] = value
        outputs[variable] = value
        return 'out'
      }
      case 'DEVICE_READ':
      case 'DEVICE_WRITE': {
        // 先判必填再报「没有能力」：`节点配置缺少 deviceId` 是用户能改的，
        // 「这个宿主缺设备会话」是改不了的 —— 两条提示的修法不同，次序不能反。
        const deviceId = requiredConfig(config, 'deviceId')
        const propertyKey = requiredConfig(config, 'propertyKey')
        throw platformError(
          'validation',
          `${type === 'DEVICE_READ' ? '读取' : '写入'}设备 ${deviceId}.${propertyKey} 需要设备会话，TS 宿主当前未移交设备动作`,
        )
      }
      case 'DELAY': {
        const millis = millisOf(config.millis)
        if (millis > 0) {
          // 真的等（见文件头）：`setTimeout` 不占线程，但占着这条请求。
          await new Promise<void>((resolve) => setTimeout(resolve, millis))
        }
        return 'out'
      }
      case 'LOG': {
        logs.push({
          nodeId,
          level: textOf(config.level) ?? 'INFO',
          message: textOf(config.message) ?? '流程日志',
        })
        return 'out'
      }
      case 'WS_OUT': {
        const variable = textOf(config.variable) ?? 'value'
        // 变量不存在时写 `undefined`：Kotlin 的 `values[variable]` 对缺键是 `null`，
        // 而 `JSON.stringify` 会把 `undefined` 属性**整个丢掉** —— 两者在响应里都是
        // 「这个键不在」，所以这里显式写成 `null` 让形状稳定。
        outputs[variable] = Object.hasOwn(values, variable) ? values[variable] : null
        return 'out'
      }
      case 'SCREEN_ACTION':
        // 画面动作由前端发起（`POST /actions`）；流程里的这个节点只是画布上的标记。
        return 'out'
      case 'SCRIPT': {
        const scriptCode = requiredConfig(config, 'scriptCode')
        const variable = textOf(config.output)
        const result = await this.executeScript(assets, scriptCode, values, tenantId)
        if (variable !== null && variable.trim().length > 0) {
          values[variable] = result
          outputs[variable] = result
        }
        return 'out'
      }
      default:
        throw platformError('validation', `未知流程节点类型：${type}`)
    }
  }

  /**
   * 执行一个脚本资产（Kotlin `executeScript()`，`:175` 起）。
   *
   * 三步，前两步是判据、第三步是解释：
   *
   * 1. 按 `kind === 'SCRIPT' && code` 找 → 找不到 400 `脚本不存在：X`；
   * 2. `content.source` 必须是字符串 → 否则 400 `脚本缺少源码：X`；
   * 3. 取本租户全部设备位号的采样 → 调共享解释器 → 取 `__result` 或整张变量表。
   *
   * ## 为什么第 3 步要「全部设备位号」而不是「脚本引用的那些」
   *
   * Kotlin 就是这么写的：`tenantAssets.filter { VARIABLE && source == "DEVICE" }`
   * 全取。多取一些采样不改变语义（`evaluateAssets()` 只对 `unresolved` 里的位号求值，
   * 其余原样带着），而少取会漏 —— 脚本里可以通过 `functionDefinitions()` 间接用到位号，
   * 静态分析不一定全覆盖。代价是 N 次 `latest()`，N 是本租户设备位号数。
   *
   * ## `runner.mjs` 那段「沿引用图补依赖」为什么必须照抄
   *
   * `script` 动作先取 `scriptReferences({content:{source}})?.variables`（脚本正文里的
   * 字面量位号引用），再**沿 `analyzeAssetReferences()` 的边**把所有被调函数的
   * `VARIABLE` 依赖补进 `required`。少了这一段，脚本里写 `Ph(dry())` 而 `dry()`
   * 内部引用 `temp_a` 时，`temp_a` 不会被求值 → 脚本里拿到 `undefined` →
   * 一次「脚本算错了」而不是「这条位号没依赖上」。
   */
  private async executeScript(
    assets: readonly ScadaAssetView[],
    scriptCode: string,
    values: Readonly<Record<string, unknown>>,
    tenantId: number | null,
  ): Promise<unknown> {
    const script = assets.find((item) => item.kind === 'SCRIPT' && item.code === scriptCode)
    if (script === undefined) {
      throw platformError('validation', `脚本不存在：${scriptCode}`)
    }
    const source = typeof script.content.source === 'string' ? script.content.source : null
    if (source === null) {
      throw platformError('validation', `脚本缺少源码：${scriptCode}`)
    }
    const deviceIds = new Set<string>()
    for (const asset of assets) {
      if (asset.kind !== 'VARIABLE' || asset.content.source !== 'DEVICE') continue
      const deviceId = asset.content.deviceId
      if (typeof deviceId === 'string') deviceIds.add(deviceId)
    }
    const observations = await this.observationsOf(deviceIds, tenantId)
    const now = Date.now()
    // 下面这一段是 `runner.mjs` 的 `script` 分支（逐句：`required` 的两个来源 →
    // `unresolved` → `evaluateAssets` → 坏质量抛错 → `run()`）。
    const references = scriptReferencesOf({ content: { source } })
    const required = new Set(references.variables)
    const edges = new Map<string, string[]>()
    for (const reference of analyzeAssetReferences(assets as never).references) {
      const list = edges.get(reference.sourceId)
      if (list === undefined) {
        edges.set(reference.sourceId, [reference.targetId])
      } else {
        list.push(reference.targetId)
      }
    }
    const byId = new Map(assets.map((asset) => [asset.id, asset]))
    const pending: string[] = [script.id]
    const seen = new Set<string>()
    while (pending.length > 0) {
      const id = pending.pop() as string
      if (seen.has(id)) continue
      seen.add(id)
      for (const targetId of edges.get(id) ?? []) {
        const target = byId.get(targetId)
        if (target?.kind === 'VARIABLE') required.add(target.code)
        if (target?.kind === 'FUNCTION') pending.push(targetId)
      }
    }
    const unresolved = [...required].filter((code) => !Object.hasOwn(values, code))
    // `observations` 的元素是**可变**数组（`assets.d.mts` 声明成 `unknown[]`），
    // 而端口给的是 `readonly unknown[]` —— 这里拷一份，与 `asset-preview.ts` 同处理。
    const readings = evaluateAssets(
      assets as never,
      observations,
      now,
      unresolved,
      undefined,
    )
    const failed = readings.find((reading) => reading.quality !== 'GOOD')
    if (failed !== undefined) {
      // 文案逐字（`runner.mjs:44`）：`位号 X 不可用（Q）：msg`。
      // `message` 可能是 `undefined` —— 模板里会变成字面量 `undefined`，
      // 那也是 runner 的行为（它拼的是 `：${failed.message}`）。照抄。
      throw platformError('validation', `位号 ${failed.code} 不可用（${failed.quality}）：${String(failed.message)}`)
    }
    const resolved: Record<string, unknown> = {}
    for (const reading of readings) {
      resolved[reading.code] = reading.value
    }
    const outcome = runScriptSource(source, {
      // 先铺求值出来的位号值，再铺调用方给的表 —— 与 runner 的 `{...resolved, ...supplied}`
      // 同一个优先级：**调用方传的赢**。
      variables: { ...resolved, ...values },
      context: {},
      functions: { ...functionDefinitions(assets as never) },
      objects: {},
    })
    const variables = outcome.variables
    // `result["__result"] ?: result`：脚本显式写出的结果变量优先，否则给整张变量表。
    return Object.hasOwn(variables, '__result') && variables['__result'] !== null && variables['__result'] !== undefined
      ? variables['__result']
      : variables
  }

  /** 一批设备的采样（`observations[deviceId]`），端口缺席时给空表。 */
  private async observationsOf(
    devices: ReadonlySet<string>,
    tenantId: number | null,
  ): Promise<Record<string, unknown[]>> {
    const telemetry = this.telemetry
    if (telemetry === undefined || devices.size === 0) return {}
    const observations: Record<string, unknown[]> = {}
    for (const deviceId of devices) {
      observations[deviceId] = [...await telemetry.latest('device', deviceId, tenantId)]
    }
    return observations
  }
}

/**
 * 脚本正文里的位号与函数引用（`assets.mjs` 的 `scriptReferences()`）。
 *
 * 入参只需要 `{ content: { source } }`：那个函数读的就是 `content.source`，
 * `id` / `code` / `kind` 一个都不用（`runner.mjs:31` 也是这么调的）。
 * 语法错误原样抛 —— 那是「脚本写坏了」，该让用户看到解释器那一句，不是我们包一层。
 */
function scriptReferencesOf(asset: { content: { source: string } }): {
  readonly variables: readonly string[]
  readonly functions: readonly string[]
} {
  return scriptReferences(asset as never)
}

/** `content.nodes` / `content.connections` 收成对象数组（非对象元素静默丢弃）。 */
function recordsOf(value: unknown): readonly FlowNode[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord)
}

/** 一个 JSON 对象（不是数组、不是 `null`）。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * `config[key]?.toString()` —— **只有 `null` / 缺键**给 `null`。
 *
 * 空串 `''` 原样保留：Kotlin 那侧 `?: "value"` 这类默认值只对 `null` 生效，所以
 * `{ output: "" }` 得到的是变量名 `""`（不是 `"value"`）。把空串也收成 `null`
 * 会让「填了个空输出名」悄悄变成「写进 `value`」—— 两个都不对，但后者更难查。
 * 要「空白也算没有」的四处（`required()` 与两个 `isNullOrBlank()`）各自显式 trim。
 */
function textOf(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return String(value)
}

/** `required(config, name)`：`节点配置缺少 X`。 */
function requiredConfig(config: Readonly<Record<string, unknown>>, name: string): string {
  const value = textOf(config[name])
  if (value === null || value.trim().length === 0) {
    throw platformError('validation', `节点配置缺少 ${name}`)
  }
  return value
}

/**
 * `DELAY` 的毫秒数（Kotlin `(config["millis"] as? Number)?.toLong()?.coerceIn(0, 60_000) ?: 0L`）。
 *
 * 三处照抄：非数值 → `0`（不是报错）、浮点**截断**（`1.9` → `1`）、越界**夹取**（不是拒绝）。
 * 前两条让「表单里填了 `1.9`」变成「等 1 毫秒」，第三条让「填了 `999999`」变成 60 秒
 * 而不是一条 400 —— Kotlin 的取向是「能跑就跑」。
 */
function millisOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  const millis = Math.trunc(value)
  if (millis < 0) return 0
  if (millis > DELAY_MAXIMUM) return DELAY_MAXIMUM
  return millis
}
