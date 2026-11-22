/**
 * 组态发布页的对外契约。
 *
 * 形状逐字对齐 Kotlin `iot-scada` 的 `ScadaPageModels.kt`：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `ScadaPageRelease` | {@link ScadaPageRelease} |
 * | `ScadaPageSummary` | {@link ScadaPageSummary} |
 * | `ScadaPageTarget` | {@link ScadaPageTarget} |
 * | `ScadaPageResolution` | {@link ScadaPageResolution} |
 *
 * 三个字段刻意保留 Kotlin 的**字符串化**编号（`revision`、`publishedAt`）：
 * 发布修订是 `BIGINT`、`publishedAt` 是 epoch 毫秒，前者会越过 2^53，
 * 后者在 JVM 上是 `Long`。前端 `PageRelease` 的 TS 声明也是 `string`，
 * 改成 `number` 会让「第几版」在大库上开始含糊。
 */

/** 一个组态资产（画面 / 图元 / 变量 / 函数…）。前端叫 `ScadaResource`。 */
export interface ScadaAssetView {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: string
  /** `BIGINT`，转成十进制字符串。 */
  readonly revision: string
  readonly content: Record<string, unknown>
}

/**
 * 一条已发布的页面快照。
 *
 * `stateRevision` 是**发布当时**的资产库修订（乐观锁的对照面），
 * `assets` 是「入口图纸 + 它引用的图元/变量」这一小批，不是全库 ——
 * Kotlin `pageAssets()` 的选择范围就是这两类引用。
 */
export interface ScadaPageRelease {
  readonly code: string
  readonly name: string
  /** 发布修订（1, 2, 3…），`BIGINT` 的十进制文本。 */
  readonly revision: string
  readonly screenCode: string
  /** 发布时资产库的修订，与 `revision` 是两条独立的线索。 */
  readonly stateRevision: string
  /** epoch 毫秒。 */
  readonly publishedAt: number
  readonly assets: readonly ScadaAssetView[]
}

/**
 * 一个发布页的**当前有效版本**及其归属租户。
 *
 * 为什么要把 `tenantId` 一起带出来：全局页（`tenant_id = 0`）被解析成候选之后，
 * 取它的完整快照必须回 `tenant_id = 0` 那一行 —— 用当前租户去取会拿到「该租户
 * 自己的版本」（如果有）或什么都拿不到。租户号是候选集的一部分，不是额外信息。
 */
export interface ScadaPageCurrent {
  /** 这一版所在的租户：当前租户，或 `GLOBAL_TENANT_ID`（全局回退）。 */
  readonly tenantId: number
  readonly summary: ScadaPageSummary
}

/** 发布历史里的一条摘要（不含 payload）。 */
export interface ScadaPageSummary {
  readonly code: string
  readonly name: string
  readonly revision: string
  readonly screenCode: string
  readonly publishedAt: number
}

/**
 * 运行态跳转的目标。
 *
 * 只回摘要：画布执行「点图元跳页」时只需要知道跳到哪个 `code`，
 * 不需要先把那一页几百 KB 的快照下载下来。
 */
export interface ScadaPageTarget {
  readonly code: string
  readonly name: string
  readonly revision: string
  readonly screenCode: string
}

/** 解析结果。`UNAVAILABLE` 覆盖「不存在」与「无权限」两种原因，避免泄漏未授权页面。 */
export interface ScadaPageResolution {
  readonly status: 'RESOLVED' | 'UNAVAILABLE' | 'AMBIGUOUS'
  readonly target?: ScadaPageTarget
}

/** 页面标识的合法形状；与 Kotlin `ScadaPageStore.validateCode()` 逐字一致。 */
export const PAGE_CODE_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/

/**
 * 可在租户未覆盖时回退全局版本（`tenant_id = 0`）的页面标识。
 *
 * 只有随应用交付的两页：`home_overview`（首页）与 `profile`（个人中心）。
 * 其余发布页严格按租户隔离 —— 放宽这个集合等于让一个租户看到另一个租户
 * 发布的内容。
 */
export const GLOBAL_PAGE_CODES: readonly string[] = ['home_overview', 'profile']

/** 全局版本所在的租户号。 */
export const GLOBAL_TENANT_ID = 0

/**
 * 一个位号的运行读数。
 *
 * 形状对齐 Kotlin `ScadaVariableReading` **和**前端 `VariableReading`
 * （`@zjarlin/scada-evaluator/assets.mjs` 的 16–31 行）。两边字段名必须一致，
 * 因为这个对象要么被宿主直接回给画布，要么被画布按 `reading.value` 取值。
 *
 * `sampledAt` 与 `alarm` 的「可缺省」是**有语义**的：`sampledAt` 缺省 = 从没采到过；
 * `alarm` 缺省在这份契约里不出现（Kotlin 默认 `NORMAL`），所以它总在。
 */
export interface ScadaVariableReading {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly value: unknown
  readonly quality: string
  readonly sampledAt?: number
  readonly message?: string
  readonly alarm: string
  readonly alarmLimit?: number
  readonly alarmLevel?: string
}

/** 一次采样在库里的原始形状（`iot_scada_variable_latest` 的一行）。 */
export interface ScadaVariableSample {
  readonly id: string
  readonly value: unknown
  readonly quality: string
  readonly sampledAt?: number
  readonly message?: string
  readonly alarm: string
  readonly alarmLimit?: number
  readonly alarmLevel?: string
}

/** `iot_scada_state` 的运行配置部分（`layout` 不在运行态视图里）。 */
export interface ScadaRuntimeSettings {
  readonly revision: string
  readonly enabled: boolean
  readonly intervalMillis: number
  readonly historyEnabled: boolean
  readonly retentionDays: number
  readonly lastRunAt?: number
  readonly error?: string
}

/**
 * 运行态视图：`GET /iot/scada-asset/runtime` 的响应。
 *
 * `status` 是**五态**，不是布尔：`DISABLED`（未启用）/ `WAITING`（启用了但还没跑过）/
 * `STALE`（跑过但超过两个周期没更新）/ `ERROR`（上次提交带错误）/ `RUNNING`。
 * 前端只按值渲染文案，所以这里是 `string` —— 但判定次序在服务端是有语义的，
 * 换成「先判 error」会让「配置了错误周期 + 从未跑过」的租户显示 `ERROR` 而不是 `WAITING`。
 */
export interface ScadaRuntimeView {
  readonly revision: string
  readonly enabled: boolean
  readonly intervalMillis: number
  readonly historyEnabled: boolean
  readonly retentionDays: number
  readonly lastRunAt?: number
  readonly status: string
  readonly values: readonly ScadaVariableReading[]
  readonly errors: readonly string[]
}
