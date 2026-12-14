/**
 * 计算点位的**服务契约**（前端只依赖这一层）。
 *
 * 为什么单独一个文件而不是塞进 `computed-point.ts`：那个文件是「形状」（AST、定义、
 * 状态），不进任何 DI 装饰器，后端与前端都能只带类型引用；这里是「能做什么」，
 * 带抽象类供 `useService()` 取实现。混在一起会让后端存储层也去 import 一个服务基类。
 */
import type {
  ComputedExpression,
  ComputedPointDetail,
  ComputedPointKind,
  ComputedPointRow,
  ComputedPointSaveInput,
  ComputedPointTestResult,
} from './computed-point.ts'

/** 列表页：`total` 与 `list` 用同一组条件，分页器不会数出比列表多的行。 */
export interface ComputedPointPage {
  readonly list: readonly ComputedPointRow[]
  readonly total: number
}

/** 列表查询：`keyword` 同时匹配点位键与名称。 */
export interface ComputedPointQuery {
  readonly keyword?: string
  readonly pageNo?: number
  readonly pageSize?: number
}

/**
 * 试算请求。
 *
 * `pointId` 与 `expression` 二选一：改公式时还没保存（只有 `expression`），
 * 已存在的点可以直接按库里那份试算。`values` 覆盖输入值，用来回答
 * 「流量翻倍泵效率怎么变」，也让设备停着时就能验证公式。
 */
export interface ComputedPointTestInput {
  readonly pointId?: string | null
  readonly kind?: string | null
  readonly expression?: ComputedExpression
  readonly values?: Readonly<Record<string, number | null>> | null
  readonly windowSeconds?: number | null
  readonly rateWindowSeconds?: number | null
  readonly precision?: number | null
  /**
   * 模拟时长（秒）：积分点的输出是「从基准时刻累加到现在的总量」，不给时间跨度
   * 就必然算成 0（首轮只建基准）。给一个时长，试算改答「按当前速率跑这么久、
   * 累计会长到多少」。只对 `INTEGRAL` 生效，其它语义忽略。
   */
  /**
   * 窗口起点值（按点位键）：窗口差值点靠「当前值 − 起点值」出数，
   * 试算时没有真实起点，就由这里给一份期初读数。只对 `WINDOW` 生效。
   */
  readonly baseline?: Readonly<Record<string, number | null>> | null
  readonly durationSeconds?: number | null
}

/**
 * 页面草稿：编辑弹窗的一份完整状态。
 *
 * `id` 为空表示新建；`revision` 是打开时的版本，保存时作为乐观锁。
 * 它放在 shared 而不是页面里：`frontend-architecture-check` 不允许页面内声明接口，
 * 而这份形状同时被「列表 → 详情 → 保存」三处复用（`null` 与 `''` 的分工也在这一处定死）。
 */
export interface ComputedPointDraft {
  id: string
  revision: string
  key: string
  title: string
  kind: ComputedPointKind
  expression: ComputedExpression
  unit: string
  precision: number | null
  windowSeconds: number | null
  rateWindowSeconds: number | null
  staleMillis: number | null
  historyPrecision: number | null
  enabled: boolean
}

/**
 * 计算点位服务。
 *
 * `deviceId` 一律是设备**资产** id（与 `/iot/device/assembly?id=` 同一口径），
 * 不是图节点 id —— 后端的图身份由它换算，前端不该知道 `iot_node`。
 */
export abstract class IotComputedPointService {
  abstract page(deviceId: string, query?: ComputedPointQuery): Promise<ComputedPointPage>

  abstract detail(deviceId: string, pointId: string): Promise<ComputedPointDetail>

  /** 新建（`id` 为空）或覆盖保存；键落库后不可改，改键会被后端拒绝。 */
  abstract save(input: ComputedPointSaveInput): Promise<ComputedPointDetail>

  abstract remove(deviceId: string, pointId: string): Promise<{ readonly removed: boolean }>

  abstract test(deviceId: string, input: ComputedPointTestInput): Promise<ComputedPointTestResult>
}
