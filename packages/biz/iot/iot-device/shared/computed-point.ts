/**
 * 计算点位：用已有测点算新测点的共享契约。
 *
 * 现场常见的三个诉求——「累计流量」「吨水能耗」「泵效率」——都不是设备直接采到的
 * 值，而是已有测点的函数。把它们做成「计算点位」而不是又一套脚本：
 *
 * - 存储面与普通测点完全一致（`iot_aggregate_latest` / `iot_aggregate_telemetry`
 *   里就是一行样本），所以实时、历史、告警三条链路**一行都不用改**；
 * - 表达式只存 **JSON AST**，服务端不做 `eval`、不落可变文本：仓库里已经有
 *   SCADA 脚本与流程表达式两套文法，再加第三套「能执行任意代码的字符串」是最坏的
 *   那种扩展；
 * - 定义与运行状态分表（`iot_computed_point` / `iot_computed_state`），状态（积分
 *   累计、窗口基线）可以独立重建，不影响定义。
 *
 * 三类语义（`kind`）：
 *
 * | kind | 含义 | 典型用途 |
 * | --- | --- | --- |
 * | `INSTANT` | 对输入当前值求值 | 泵效率、单位换算、差值 |
 * | `INTEGRAL` | 对速率按时间积分并累计 | 累计流量（瞬时流量 → m³） |
 * | `WINDOW` | 按固定窗口取首尾差 | 吨水能耗（窗口内电量差 ÷ 流量差） |
 *
 * 三条贯穿全部类别的约定：
 *
 * 1. **质量取最差档**（BAD > STALE > WAITING > OK）：任何一个输入不可信，输出
 *    也不可信。用「最好那一档」会让一个坏点的计算结果看起来完全正常。
 * 2. **缺值不出数**：输入没有值就输出 `value: null`，绝不拿 0 或上一次的值顶上。
 * 3. **拓扑序求值**：计算点可以引用另一个计算点的键，同一次求值内按依赖顺序算完，
 *    不让上层等下一个采集周期。
 */

/** 计算点的三种语义。 */
export const COMPUTED_POINT_KINDS = ['INSTANT', 'INTEGRAL', 'WINDOW'] as const
export type ComputedPointKind = (typeof COMPUTED_POINT_KINDS)[number]

/**
 * 表达式允许调用的函数白名单。
 *
 * 白名单而不是「注册表」：新增函数必须同时改这里、`computed-expression.ts` 与文档，
 * 三处不一致时类型检查先红。`Sum` / `Avg` 这类多变参聚合刻意不做——窗口聚合属于
 * `WINDOW` 语义，塞进标量表达式会让「这个点到底在算哪段时间」变得说不清。
 */
export const COMPUTED_FUNCTIONS = ['Abs', 'Sqrt', 'Min', 'Max', 'Round', 'If'] as const
export type ComputedFunction = (typeof COMPUTED_FUNCTIONS)[number]

/** 四则运算节点。 */
export const COMPUTED_BINARY_OPERATORS = ['ADD', 'SUB', 'MUL', 'DIV'] as const
export type ComputedBinaryOperator = (typeof COMPUTED_BINARY_OPERATORS)[number]

/**
 * 表达式节点。
 *
 * 用「显式 AST 联合」而不是 `{ op: string; ... }`：写侧校验、读侧求值、前端渲染
 * 三处都要按 `op` 分支，联合类型让漏掉一个分支在编译期就报错。
 */
export type ComputedExpression =
  /** 引用一个已有点位的键（普通测点或同设备的另一个计算点）。 */
  | { readonly op: 'POINT'; readonly key: string }
  /** 数值常量（同单位原始量，不做单位换算）。 */
  | { readonly op: 'NUMBER'; readonly value: number }
  /** 空值常量：用于 `If(cond, x, NULL)` 这类「条件不满足就不出数」。 */
  | { readonly op: 'NULL' }
  | {
    readonly op: ComputedBinaryOperator
    readonly left: ComputedExpression
    readonly right: ComputedExpression
  }
  /** 取负。 */
  | { readonly op: 'NEG'; readonly value: ComputedExpression }
  | {
    readonly op: 'CALL'
    readonly fn: ComputedFunction
    readonly args: readonly ComputedExpression[]
  }

/**
 * AST 的硬上限。
 *
 * 上限存在的理由是求值与校验都在请求线程/采集线程上跑：一棵病态的树（上千层嵌套）
 * 能把 worker 卡死，而现场没有任何正当用法需要它。32 层足够表达现场所有公式。
 */
export const COMPUTED_MAX_DEPTH = 32
/** 单棵表达式树的节点数上限。 */
export const COMPUTED_MAX_NODES = 256

/**
 * 计算点键的形状：与私有能力标识同一套正则。
 *
 * 键会被当作 `identifier` 写进历史表，并被规则引擎当作事实码使用，所以既不能带
 * 空白，也不能与物模型属性撞名——撞名的判据在写侧校验里（同设备唯一 + 不与已有
 * 测点键重复）。
 */
export const COMPUTED_POINT_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

/** 质量档位排序：值越大越差。用于「取最差」。 */
export const COMPUTED_QUALITY_RANK: Readonly<Record<string, number>> = {
  OK: 0,
  WAITING: 1,
  STALE: 2,
  BAD: 3,
}

/** 默认积分速率窗口：一小时的速率（m³/h、kW 都是这个量级）。 */
export const COMPUTED_DEFAULT_RATE_WINDOW_SECONDS = 3600
/** 默认窗口长度：一小时（吨水能耗一类按小时结算）。 */
export const COMPUTED_DEFAULT_WINDOW_SECONDS = 3600
/** 采样间隔的缺省值：没有任何连接信息时按 5 秒估算「多久该来一个新值」。 */
export const COMPUTED_DEFAULT_INTERVAL_MILLIS = 5_000
/** 过期判据的下限：再快的求值节拍也不该把 30 秒内到过的值判成过期。 */
export const COMPUTED_MIN_STALE_MILLIS = 30_000

/**
 * 一个计算点的定义（落库形状）。
 *
 * `expression` 与 `inputs` 都存 JSON 原文：`inputs` 是把表达式里所有 `POINT` 键
 * 展开后的冗余列，用于「按输入批量查最新值」与「环检测」——不必每次把 AST 走一遍。
 */
export interface ComputedPointDefinition {
  readonly id: string
  /** 设备节点 id（`iot_node.id`），样本就是按它落库的。 */
  readonly nodeId: string
  /** 设备资产 id（`iot_device.id`），接口层用它对客。 */
  readonly deviceId: string | null
  readonly key: string
  readonly title: string
  readonly kind: ComputedPointKind
  readonly expression: ComputedExpression
  readonly inputs: readonly string[]
  readonly unit: string | null
  readonly precision: number | null
  readonly windowSeconds: number | null
  readonly rateWindowSeconds: number | null
  readonly staleMillis: number | null
  readonly historyPrecision: number | null
  readonly enabled: boolean
  /** 定义版本，每次保存自增；只做写侧乐观锁与排障用，不参与求值。 */
  readonly revision: string
}

/**
 * 一个计算点的运行状态。
 *
 * 三类语义共用一张表：`INSTANT` 全空；`INTEGRAL` 用 `accumulator` +
 * `lastSourceMillis`；`WINDOW` 用 `windowStartMillis` + `windowBaseline` +
 * `windowEmittedMillis`。分成三张表会让「同一台设备的状态一次读完」变成三次查询，
 * 而这里每 5 秒就要读一次。
 */
export interface ComputedPointState {
  readonly pointId: string
  /** `INTEGRAL` 的累计值。 */
  readonly accumulator: number | null
  /** `INTEGRAL` 上一次成功积分到的时刻（毫秒）。 */
  readonly lastSourceMillis: number | null
  /** `WINDOW` 当前窗口起点（毫秒，对齐到窗口边界）。 */
  readonly windowStartMillis: number | null
  /** `WINDOW` 当前窗口起点时各输入的取值：`{ [key]: number }`。 */
  readonly windowBaseline: Readonly<Record<string, number>> | null
  /** `WINDOW` 已经产出过的窗口终点，用于防重复产出。 */
  readonly windowEmittedMillis: number | null
}

/** 一个输入点的「当前值」：来自最新值表或本地已算出的计算点。 */
export interface ComputedInputValue {
  readonly value: number | null
  readonly quality: string
  /**
   * 源时间戳（设备给的时间）。**可能为 `null`**：Modbus/TCP 这类协议没有设备时间，
   * 采集写进来的 `source_time` 就是空的。
   */
  readonly sourceTimeMillis: number | null
  /**
   * 这一行的入库时刻（`iot_aggregate_latest.sampled_at`）。
   *
   * 判断「多久没有新值」必须两条时钟都看：只看 `sourceTimeMillis` 时，凡是设备不给
   * 时间戳的协议（Modbus 就是）都会被判成「已过期」——线上表现是源测点每秒都在刷
   * 「正常」，计算点却一直 `STALE` + 空值，错误详情写着「超过 30 秒没有新值」。
   * 采集侧自己也用这个口径（`connection.collectionState`）。
   */
  readonly sampledAtMillis?: number | null
}

/** 保存请求。`id` 为空表示新建；`expectedRevision` 为空表示不校验版本。 */
export interface ComputedPointSaveInput {
  readonly id?: string | null
  readonly deviceId: string
  readonly key: string
  readonly title: string
  readonly kind: ComputedPointKind
  readonly expression: ComputedExpression
  readonly unit?: string | null
  readonly precision?: number | null
  readonly windowSeconds?: number | null
  readonly rateWindowSeconds?: number | null
  readonly staleMillis?: number | null
  readonly historyPrecision?: number | null
  readonly enabled?: boolean
  readonly expectedRevision?: string | null
}

/** 列表行：比定义多一个 `updatedAt`，少掉表达式（列表不渲染公式）。 */
export interface ComputedPointRow {
  readonly id: string
  readonly deviceId: string | null
  readonly key: string
  readonly title: string
  readonly kind: ComputedPointKind
  readonly unit: string | null
  readonly precision: number | null
  readonly windowSeconds: number | null
  readonly rateWindowSeconds: number | null
  readonly staleMillis: number | null
  /** 历史压缩精度（0~100，空 = 平台默认）。列表与详情都带，编辑弹窗才不会把它清空。 */
  readonly historyPrecision: number | null
  readonly enabled: boolean
  readonly revision: string
  readonly inputs: readonly string[]
  readonly updatedAtMillis: number | null
}

/** 详情：列表行 + 表达式 + 最近一次产出（没有就全空）。 */
export interface ComputedPointDetail {
  readonly point: ComputedPointRow
  readonly expression: ComputedExpression
  readonly lastValue: number | null
  readonly lastName: string
  readonly lastQuality: string | null
  readonly lastSourceTimeMillis: number | null
  readonly state: ComputedPointState | null
}

/** `POST /test` 的结果：值、错误、以及每个输入实际取到的值。 */
export interface ComputedPointTestResult {
  /**
   * 输出值。积分点带模拟时长时是**预估累计**（已有累计 + 本段增量），
   * 否则就是当前这一轮的产出（积分点即当前累计，首轮为 0）。
   */
  readonly value: number | null
  readonly error: string | null
  readonly sources: readonly {
    readonly key: string
    readonly value: number | null
    readonly quality: string
    readonly sourceTimeMillis: number | null
  }[]
  readonly state: ComputedPointState | null
  /** 积分点：表达式在给定输入下的瞬时速率（其余语义为 `null`）。 */
  readonly rate?: number | null
  /** 积分点：模拟时长内的增量（`速率 ÷ 速率窗口 × 模拟时长`）。 */
  readonly increment?: number | null
  /** 积分点：实际参与折算的速率窗口（秒），页面上要跟着速率一起显示。 */
  readonly rateWindowSeconds?: number | null
  /** 积分点：实际采用的模拟时长（秒），被上下限夹过之后的值。 */
  readonly simulatedSeconds?: number | null
  /** 窗口点：按给定起点算出的每个输入的增量（当前值 − 起点值）。 */
  readonly deltas?: Readonly<Record<string, number | null>> | null
}

/**
 * 表达式里引用到的全部点位键（按出现顺序去重）。
 *
 * 保存时落 `inputs` 列、运行期按它批量读最新值、校验时按它查环 —— 三处共用这一个
 * 实现，避免「校验放过、运行期读不到」这类只在现场才出现的分叉。
 */
export function collectExpressionKeys(expression: ComputedExpression): readonly string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  visit(expression, 0)
  return keys

  function visit(node: ComputedExpression, depth: number): void {
    if (depth > COMPUTED_MAX_DEPTH) return
    switch (node.op) {
      case 'POINT':
        if (!seen.has(node.key)) {
          seen.add(node.key)
          keys.push(node.key)
        }
        return
      case 'NUMBER':
      case 'NULL':
        return
      case 'ADD':
      case 'SUB':
      case 'MUL':
      case 'DIV':
        visit(node.left, depth + 1)
        visit(node.right, depth + 1)
        return
      case 'NEG':
        visit(node.value, depth + 1)
        return
      case 'CALL':
        for (const argument of node.args) visit(argument, depth + 1)
        return
    }
  }
}

/** 表达式树的最大深度（根为 1）。 */
export function expressionDepth(expression: ComputedExpression): number {
  switch (expression.op) {
    case 'POINT':
    case 'NUMBER':
    case 'NULL':
      return 1
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
      return 1 + Math.max(expressionDepth(expression.left), expressionDepth(expression.right))
    case 'NEG':
      return 1 + expressionDepth(expression.value)
    case 'CALL':
      return 1 + expression.args.reduce((deepest, argument) => Math.max(deepest, expressionDepth(argument)), 0)
  }
}

/** 表达式树的节点数。 */
export function expressionNodeCount(expression: ComputedExpression): number {
  switch (expression.op) {
    case 'POINT':
    case 'NUMBER':
    case 'NULL':
      return 1
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
      return 1 + expressionNodeCount(expression.left) + expressionNodeCount(expression.right)
    case 'NEG':
      return 1 + expressionNodeCount(expression.value)
    case 'CALL':
      return 1 + expression.args.reduce((total, argument) => total + expressionNodeCount(argument), 0)
  }
}
