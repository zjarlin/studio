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
  readonly tenantId: string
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

/**
 * `POST /iot/scada-asset/pages` 的请求体（Kotlin `ScadaPagePublish` 逐字同形）。
 *
 * 五个字段全必填，两条修订各管一件事：
 *
 * | 字段 | 防的是什么 |
 * | --- | --- |
 * | `expectedStateRevision` | 资产库改过（有人存了画面 / 位号）→ 409，先重载再发 |
 * | `expectedRevision` | 这个页面已经有人发过新版本 → 409，先看历史再发 |
 *
 * 两者不能合成一个：同一份资产可以有多个页面，而「资产变了」与「这个页面变了」
 * 是两条独立的线索。合成一个会让「别人发了另一个页面」也挡住你发这一个。
 */
export interface ScadaPagePublish {
  readonly code: string
  readonly name: string
  readonly screenCode: string
  readonly expectedStateRevision: string
  readonly expectedRevision: string
}

/**
 * `POST /iot/scada-asset/pages/{code}/rollback` 的请求体（Kotlin `ScadaPageRollback`）。
 *
 * 回滚**不是**「删掉新版本」，而是**再发一版**：新一版的 `revision` 是
 * `max(revision) + 1`，内容取被回滚那一版的 payload。这样追溯链仍然是一条
 * 单向递增的序列，「回到第 N 版」这件事本身也是一次发布。
 */
export interface ScadaPageRollback {
  /** 要回到的那一版（十进制文本）。 */
  readonly revision: string
  /** 这个页面当前的最新修订（乐观锁）。 */
  readonly expectedRevision: string
}

/** 页面标识的合法形状；与 Kotlin `ScadaPageStore.validateCode()` 逐字一致。 */
export const PAGE_CODE_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/

/**
 * 副作用提示：这里曾经有一份 `GLOBAL_PAGE_CODES`（`['home_overview', 'profile']`），
 * 已经**删除**，不要再加回来。
 *
 * 它把「哪些页面随应用交付」写进了源码。这个问题的正确答案永远在库里：
 * 随应用交付的版本就是 `tenant_id = 0` 的那批行。写死两份之后，新增第三张随应用
 * 交付的页面（本轮七张画布页正是如此）就必须同时改源码、重发前端、再重启后端，
 * 而且漏改**不会报错** —— 只有真去点那个菜单才会发现 404。
 *
 * 现在的判据只有一条，见 `page-repository.latestGlobalRelease()`：
 * 「租户自己没发过这一页 ⇒ 允许看 `tenant_id = 0` 的同 code 版本」。
 * 那样加一页只需要一条迁移，不需要动代码。
 */

/** 全局版本所在的租户号。 */
export const GLOBAL_TENANT_ID = '0'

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

/**
 * 一个位号的历史采样（Kotlin `ScadaVariableHistory` 逐字同形）。
 *
 * 三个编号列是**十进制字符串**：`id` 是雪花号、`configurationRevision` 是 `BIGINT`
 * 的精确投影，两者过 `number` 都会丢精度。`sampledAt` / `recordedAt` 相反是
 * **数字**：它们是毫秒时间戳（永远小于 2^53），而前端要拿它们做时间轴刻度与
 * `new Date(...)` —— 给字符串会让页面自己再转一次，两处转法不一致就错位。
 *
 * `message` 对应库里的 `error` 列（Kotlin 里这个字段就叫 `message`）：它是
 * 「这一次采样为什么失败」，与 `quality`（`GOOD` / `BAD`）是两件事。
 */
export interface ScadaVariableHistory {
  readonly id: string
  readonly configurationRevision: string
  readonly sampledAt?: number
  readonly recordedAt: number
  readonly value: unknown
  readonly quality: string
  readonly message?: string
}

/** 变量历史一页（Kotlin `ScadaVariableHistoryPage`：只有 `list` 与 `total`）。 */
export interface ScadaVariableHistoryPage {
  readonly list: readonly ScadaVariableHistory[]
  readonly total: number
}

/**
 * 资产库的完整状态：`GET /iot/scada-asset/state` 的响应，也是每次写操作的返回值。
 *
 * 与 Kotlin `ScadaAssetState` 逐字同形（`ScadaAssetModels.kt:14`）：
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `initialized` | `iot_scada_state` 里有没有本租户那一行 |
 * | `revision` | **聚合修订**：一套画布 + 全部资产的乐观锁基准，不是任何单个资产的修订 |
 * | `assets` | 本租户的非图元资产 + 全局图元目录（两次查询拼起来，见仓库注释） |
 * | `layout` | 画布的目录树 / 起始页等前端布局，存储层只保证原样往返 |
 *
 * `initialized` 与「`assets` 为空」是**两件事**：新租户第一次进工程时
 * `initialized=false` 且 `assets` 只有全局图元，前端据此给「创建第一张画面」的引导
 * 而不是一个空列表。
 *
 * `assets` 的顺序会进响应（`ORDER BY kind,name,id` 之后追加图元），前端按它渲染
 * 目录树 —— 所以这不是「随便一个集合」，换成 `Set` 或重新排序都会改变可见行为。
 */
export interface ScadaAssetState {
  readonly initialized: boolean
  readonly revision: string
  readonly assets: readonly ScadaAssetView[]
  readonly layout: Record<string, unknown>
}

/**
 * 点表导出的响应（Kotlin `ScadaTableExport` 逐字同形：只有一个 `text`）。
 *
 * 包成对象而不是直接回字符串：旧协议的信封只认 JSON 对象，裸字符串会让
 * `data` 变成一个字符串，而前端 `variableTable()` 读的是 `result.text`。
 */
export interface ScadaTableExport {
  readonly text: string
}

/**
 * 点表的**提交/校验入参**（Kotlin `ScadaTableInput` 逐字同形）。
 *
 * 两个字段都必填：
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `text` | 整份点表原文（TSV 或 CSV，可以带表头与注释行） |
 * | `deleteMissing` | 为真时「点表里不再出现的现有资产」进入删除计划；默认关闭 |
 *
 * `deleteMissing` 默认关闭是**安全默认**：用户从 Excel 里只粘了三行想改三个位号，
 * 开着它等于一键删掉另外九百多个。
 */
export interface ScadaTableInput {
  readonly text: string
  readonly deleteMissing?: boolean
}

/**
 * 点表**保存**的入参（Kotlin `ScadaTableSave` 逐字同形）：比 {@link ScadaTableInput}
 * 多一个 `expectedRevision`。
 *
 * 乐观锁的对照面是**聚合修订**（`iot_scada_state.revision`），不是某个资产的修订：
 * 点表是一次批量改写，它要防的是「另一个成员在这期间改了别的资产」，而那件事
 * 只体现在聚合修订上。
 */
export interface ScadaTableSave {
  readonly expectedRevision: string
  readonly text: string
  readonly deleteMissing?: boolean
}

/** 计划里的一条问题。`line` 为 0 表示整体问题（容量、未列入删除这类不属于某一行）。 */
export interface ScadaTableIssue {
  readonly line: number
  readonly code: string | null
  readonly message: string
}

/** 计划里的一行；`action` 取值 `CREATE` / `UPDATE` / `UNCHANGED` / `DELETE` / `INVALID`。 */
export interface ScadaTableRowPlan {
  readonly line: number
  readonly code: string
  readonly name: string
  readonly action: string
}

/**
 * 一份点表计划（Kotlin `ScadaTablePlan` 逐字同形）。
 *
 * 它是 `POST /variable-table` 与 `POST /function-table` 的**响应** —— 预览不写库，
 * 只回答「会发生什么」：多少个新增、多少个修改、多少个没变化、多少个会被删、
 * 哪几行有问题。前端拿它渲染「导入预览」对话框。
 *
 * `canSave` 是 `issues.isEmpty() && rows.isNotEmpty()`：**两个条件都要**。一份
 * 「每行都有问题」的点表在 `issues` 里已经体现了，但一份**空**点表（只有表头与
 * 注释）不产生任何问题，那时要靠 `rows` 为空来拒绝 —— 否则「保存了 0 行」会静默成功。
 */
export interface ScadaTablePlan {
  readonly revision: string
  readonly rows: readonly ScadaTableRowPlan[]
  readonly issues: readonly ScadaTableIssue[]
  readonly creates: number
  readonly updates: number
  readonly unchanged: number
  readonly deleted: number
  readonly invalid: number
  readonly canSave: boolean
}

/**
 * 流程列表里的一行（Kotlin `ScadaFlowSummary` 逐字同形）。
 *
 * **不含 `content`**：流程面板的列表只要「哪个流程、多少节点」，把每份流程图
 * 都塞进来会让「有 30 个流程」的请求变成一次几 MB 的响应，而列表里一个节点也
 * 不画。真文档由 `GET /flows/{code}` 单独取。
 *
 * `nodeCount` 是**顶层** `content.nodes` 的长度（Kotlin `(asset.content["nodes"] as? List<*>).orEmpty().size`）：
 * 不是递归统计、也不数连线 —— 它只是列表页那个「12 个节点」的角标。
 */
export interface ScadaFlowSummary {
  readonly id: string
  readonly code: string
  readonly name: string
  /** `BIGINT`，转成十进制字符串。 */
  readonly revision: string
  readonly nodeCount: number
}

/**
 * 资产库回收站里的一个归档资产（Kotlin `ScadaArchivedAsset` 逐字同形）。
 *
 * **不含 `content`**：回收站只列身份，列表页要显示的是「谁在什么时候被删了」。
 * 真内容只在恢复时按 id 回表取 —— 把几百 KB 的图纸一起塞进分页会连带让
 * 「回收站有 500 个画面」这种请求变成一次几十 MB 的响应。
 *
 * `revision` 是归档后**仍然保留**的那个修订号（归档也自增），恢复时前端要拿它
 * 做乐观锁的对照面。
 */
export interface ScadaArchivedAsset {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: string
  /** `BIGINT`，转成十进制字符串。 */
  readonly revision: string
}

/**
 * 回收站一页（Kotlin `ScadaArchivedAssetPage`）。
 *
 * `total` 是**当前类型**的归档总数（不带 `pageNo` / `pageSize` 的 count），
 * 不是 `list.length` —— 前端靠它算总页数。
 */
export interface ScadaArchivedAssetPage {
  readonly list: readonly ScadaArchivedAsset[]
  readonly total: number
}

/**
 * 回收站支持的资产类型（Kotlin `archived()` 里那个 `setOf(...)` 逐字）。
 *
 * **顺序也是语义**：报错文案里不带它，但用例与文档都按这个顺序读；更重要的是
 * 它同时是「哪些 kind 可以进回收站」的唯一定义 —— 少一个会让那种资产恢复不了
 * （`restore-resource` 的 SQL 用的是同一份集合），多一个则会让 `/archived`
 * 返回一条 `restore` 不认的行。
 */
export const ARCHIVABLE_ASSET_KINDS: readonly string[] = [
  'SCREEN',
  'VARIABLE',
  'FUNCTION',
  'SCRIPT',
  'FLOW',
  'SYMBOL',
  'CONTROL_LOGIC',
  'API',
]

/**
 * 资产变更历史里的一条（Kotlin `ScadaAssetChange` 逐字同形）。
 *
 * 这是**审计摘要**，不含资产原文：`content_snapshot` 只在 `version` 那一条端点上
 * 按 `changeId` 单取一次。列表页要显示「谁在什么时候把哪个资产改成了第几版」，
 * 一个字节的 `content` 都用不到，而它可能是几百 KB 的图纸。
 *
 * 四个字段的「可缺省」各有原因，都不是随手加的：
 *
 * | 字段 | 什么时候缺 |
 * | --- | --- |
 * | `operatorId` | 系统任务写入的历史没有操作者 |
 * | `digest` / `contentBytes` | 两张补列是后加的迁移（`V20261013_180000` / `V20261014_200000`），旧行是 NULL |
 * | `restorable` | 同上：旧行没有 `content_snapshot`，恢复不了 |
 *
 * `restorable` **不是** `contentSnapshot !== null` 的客户端推导 —— 前端不该知道
 * 「哪一列是否存在」这种存储细节，而这条判定一旦分叉（比如某次只写了
 * `content_bytes` 没写 `content_snapshot`），恢复按钮就会给一个必然 409 的入口。
 */
export interface ScadaAssetChange {
  readonly id: string
  readonly assetId: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly action: string
  /** `BIGINT`，十进制字符串。改完之后的资产修订。 */
  readonly revision: string
  /** 操作者用户号，`BIGINT` 的十进制文本；系统任务写入时缺省。 */
  readonly operatorId?: string | null
  /** `yyyy-MM-dd HH:mm:ss`（`TIMESTAMP WITHOUT TIME ZONE` 的旧协议形态）。 */
  readonly changedAt: string
  /** 该次写入的内容摘要（规范化 JSON 的 SHA-256 前 16 位）；两版相同说明内容没变。 */
  readonly digest?: string | null
  /** 该次写入的内容字节数；列表不返回原文。 */
  readonly contentBytes?: number | null
  /** 有没有内容快照 —— 只有带了才能从这一版恢复。 */
  readonly restorable: boolean
}

/**
 * 变更历史一页（Kotlin `ScadaAssetChangePage`）。
 *
 * `total` 是**当前筛选条件**下的总数（`assetId` 为空时是整个租户），
 * 不是 `list.length`。
 */
export interface ScadaAssetChangePage {
  readonly list: readonly ScadaAssetChange[]
  readonly total: number
}

/**
 * 某一版历史的内容快照（Kotlin `ScadaAssetVersion`）。
 *
 * 这是**唯一**会返回资产原文的读端点，所以它必须按 `changeId` + `assetId` 两个
 * 条件命中一行：只按 `changeId` 取会让跨租户的人拿到别人资产的原文。
 *
 * 恢复仍走普通保存（`PUT /resource`），不在这里直接写库 —— 那一层要做乐观锁与
 * 引用校验，把写能力藏进一个「读版本」的端点会让「谁改的」在审计里断链。
 */
export interface ScadaAssetVersion {
  readonly changeId: string
  readonly assetId: string
  readonly code: string
  readonly name: string
  readonly kind: string
  /** `BIGINT`，十进制字符串。这一版当时的资产修订。 */
  readonly revision: string
  readonly content: Record<string, unknown>
}

/**
 * `PUT /iot/scada-asset/runtime` 的请求体（Kotlin `ScadaRuntimeConfiguration` 逐字同形）。
 *
 * 五个字段都是**必填**：Kotlin 的数据类是五个非空属性，Jackson 对缺键抛
 * `ContentTransformationException` → 400 `请求体缺失、格式错误或 Content-Type 不受支持`。
 * 所以 TS 侧不允许任何一个字段缺省 —— 「不传 enabled 就当 false」会让一次漏传的
 * 提交静默停掉采集。
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `expectedRevision` | **聚合修订**的乐观锁基准，十进制字符串（`bigint` 的精确投影） |
 * | `enabled` | 采集总开关；关掉之后运行态视图是 `DISABLED` 且读数一律置空 |
 * | `intervalMillis` | 采集周期，**1000…3600000**（越界是 400，不是「夹到边界」） |
 * | `historyEnabled` | 是否落历史采样；关掉只影响历史查询，不影响最新值 |
 * | `retentionDays` | 历史保留天数，**1…365**（同上，越界 400） |
 *
 * `expectedRevision` 用字符串而不是 `number`：聚合修订是 `BIGINT`，转 double 之后
 * 19 位修订号会丢精度，而乐观锁判据的失效方式是「永远相等」（静默失效）。
 */
export interface ScadaRuntimeConfiguration {
  readonly expectedRevision: string
  readonly enabled: boolean
  readonly intervalMillis: number
  readonly historyEnabled: boolean
  readonly retentionDays: number
}

/**
 * `POST /iot/scada-asset/delete-resource` 的请求体（Kotlin `ScadaResourceDelete`）。
 *
 * `id` 是**十进制字符串**：19 位雪花号过 `number` 会丢精度（`legacyBodyId()` 对
 * 非安全整数直接给 400，而不是静默查错行）。`expectedRevision` 是资产自己的修订，
 * 不是聚合修订 —— 删的是一个资产，冲突判定也只在它身上。
 */
export interface ScadaResourceDelete {
  readonly id: string
  readonly expectedRevision: string
}

/**
 * `PUT /iot/scada-asset/symbols` 的请求体（Kotlin `ScadaResourceSave`）。
 *
 * 六个字段里只有 `id` 可缺省：`null`/缺键 = **新建**，给了 = 改写那一行。
 * 这个「可选」不能换成「另一个端点」—— 前端的新建与编辑共用同一个对话框，
 * 它只知道「这次有没有 id」。
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `id` | 目标行的十进制标识；缺省是新建 |
 * | `expectedRevision` | 乐观锁基准：新建时必须是 `"0"`（`requireRevision(input.expectedRevision, "0")`） |
 * | `code` | 资产标识；**不可修改**（改了报 400 `资产标识与类型不可修改；名称可以修改`） |
 * | `name` | 显示名，1…80 个有效字符 |
 * | `kind` | 资产类型；同样不可修改 |
 * | `content` | 内容对象，各 kind 各自校验 |
 *
 * 五个非空字段都**不给默认值**：Kotlin 的数据类是五个非空属性（只有 `id` 可空），
 * Jackson 对缺键抛 `ContentTransformationException` → 400
 * `请求体缺失、格式错误或 Content-Type 不受支持`。兜一个默认值会让「漏传 kind 的
 * 一次提交」看起来像「新建了一个空资产」。
 */
export interface ScadaResourceSave {
  readonly id?: string
  readonly expectedRevision: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
}

/**
 * `PUT /iot/scada-asset/drawings` 的请求体（Kotlin `ScadaDrawingSave`）。
 *
 * 三个字段全部必填，而且**形状判据与 `ScadaResourceSave` 不同**：
 *
 * | 字段 | Kotlin 类型 | 注意 |
 * | --- | --- | --- |
 * | `expectedRevision` | `String` | **聚合**修订（`iot_scada_state.revision`），不是某张画面的修订 |
 * | `views` | `List<Map<String, Any?>>` | 每个元素是**一整份画面内容**（不是「画面列表 + 单独内容」） |
 * | `layout` | `Map<String, Any?>` | 租户级布局（视图与导航），同一次提交里整份替换 |
 *
 * `views` 的元素里 `id` / `name` 由**服务层**从内容里取（`view["id"]` / `view["name"]`），
 * 不在这一层投影成字段：Kotlin 的 `List<Map<String, Any?>>` 就是这样收的，而
 * 「缺少标识」「缺少名称」两句 400 也归服务层给。
 *
 * 三个字段都不给默认值：Kotlin 的数据类是三个非空属性，Jackson 对缺键抛
 * `ContentTransformationException` → 400 `请求体缺失、格式错误或 Content-Type 不受支持`。
 * `views: []` **合法**（它表示「本租户一张画面都不保留」，被引用的那些会在服务层 409）。
 */
export interface ScadaDrawingSave {
  readonly expectedRevision: string
  readonly views: readonly Readonly<Record<string, unknown>>[]
  readonly layout: Record<string, unknown>
}

/**
 * `POST /iot/scada-asset/symbols/restore`（以及 `POST /restore-resource`）的请求体
 * （Kotlin `ScadaResourceRestore`）。
 *
 * 只有两个字段，两个都必填：`id` 是要恢复的**已归档**行，`expectedRevision` 是它
 * 归档后仍然保留的那个修订号（回收站列表把它给了前端，恢复时前端原样带回）。
 *
 * `id` 与 `expectedRevision` 都是十进制字符串：19 位雪花号过 `number` 会丢精度，
 * 而 `revision` 是 `BIGINT` 的精确投影 —— 两者的失效方式都是「静默查错行」。
 */
export interface ScadaResourceRestore {
  readonly id: string
  readonly expectedRevision: string
}

/**
 * 工程包的格式标识与版本（Kotlin `SCADA_BUNDLE_FORMAT` / `SCADA_BUNDLE_VERSION`）。
 *
 * `format` 不是品牌字符串而是**拒绝条件**：`requireBundle()` 的第一句把它与常量比，
 * 不等就 400「不是本平台的工程包」。放在 shared 是因为三个端点（导出 / 预览 / 导入）
 * 与前端落盘的文件都用它 —— 一处写错会让「导出的包自己都导不回来」。
 */
export const SCADA_BUNDLE_FORMAT = 'iot-platform.scada.bundle'

/** 工程包版本；导入时**只**接受这一个值（版本升级要同时改两端）。 */
export const SCADA_BUNDLE_VERSION = 1

/**
 * 一份工程包里的**一条**资产（Kotlin `ScadaBundleAsset`）。
 *
 * 与 {@link ScadaAssetView} 的差别是**没有 `id` 与 `revision`**：工程包是可离线
 * 保存、可迁到别的租户的快照，里面的引用一律写成 `code`（位号标识）而不是内部
 * 雪花号 —— 后者在目标租户里没有意义。`id` 只在落库那一刻按 `code` 现分配。
 */
export interface ScadaBundleAsset {
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
}

/**
 * 一份工程包（Kotlin `ScadaBundle`）。
 *
 * `revision` 是**导出时**的聚合修订，`exportedAt` 是 epoch 毫秒。
 * 两者都是「这份包从哪个状态导出来的」的说明，导入时都不参与判定 ——
 * 导入的乐观锁是另一条：`you` 提交时库里的聚合修订与包里那一个不一样也照样导
 * （Kotlin 同样不判，因为包可能来自另一个租户）。
 */
export interface ScadaBundle {
  readonly format: string
  readonly version: number
  readonly revision: string
  readonly exportedAt: number
  readonly assets: readonly ScadaBundleAsset[]
  readonly layout: Record<string, unknown>
}

/**
 * 导入结果（Kotlin `ScadaBundleResult`）：**只回报可读的数量**，内部身份不外泄。
 *
 * `state` 是导入后的整库快照，前端直接换掉本地目录 —— 与 `PUT /drawings` 的
 * 响应同一个理由（导入可能凭空多出几十条资产，让前端自己算一遍没有意义）。
 */
export interface ScadaBundleResult {
  readonly created: number
  readonly skipped: number
  readonly state: ScadaAssetState
}

/**
 * 一条导入计划（Kotlin `ScadaBundlePlanItem`）。
 *
 * `action` 只有四个取值，而且是**给用户读的结论**而不是建议：
 * `CREATE` / `UPDATE` / `SKIP` / `CONFLICT`。`reason` 只在 `SKIP` 与 `CONFLICT`
 * 上有值（前者说明「为什么不覆盖」，后者说明「为什么不合法」）。
 */
export interface ScadaBundlePlanItem {
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly action: string
  readonly reason?: string | null
}

/** 一条阻断整包导入的冲突（Kotlin `ScadaBundleConflict`）。 */
export interface ScadaBundleConflict {
  readonly code: string
  readonly name: string
  readonly reason: string
}

/**
 * 导入计划（Kotlin `ScadaBundlePlan`）：**只读**，不写库、不推进修订。
 *
 * `canImport` 为 `false` 时提交也一定会被拒 —— 预览与提交走同一份判定
 * （`requireBundle` / 类型一致性 / 引用还原 / 配额 / 内容与设备 / 引用完整性），
 * 所以不会出现「预览通过、提交失败」的分歧。这条一致性是刻意的：
 * 用户在预览页看到「可导入」之后才点确认，两边判定一旦分叉，那个按钮就是在骗人。
 */
export interface ScadaBundlePlan {
  readonly revision: string
  readonly items: readonly ScadaBundlePlanItem[]
  readonly creates: number
  readonly updates: number
  readonly skipped: number
  readonly conflicts: readonly ScadaBundleConflict[]
  readonly canImport: boolean
}

// ---------------------------------------------------------------------------
// 节点求值：`POST /preview` 与 `POST /control-preview`
// ---------------------------------------------------------------------------

/**
 * `POST /iot/scada-asset/preview` 的请求体（Kotlin `ScadaPreviewInput` 逐字同形）。
 *
 * 这是「函数/变量试算」：用户改完表达式点「试算」，服务端拿**库里的已保存版本**
 * 当世界、把请求里这份草稿当成一条临时资产插进去算一次，一个字节都不落库。
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `resource` | 草稿资产（`ScadaResourceSave` 形状，`id` 可缺省）；它替换掉同 id 的已保存版本 |
 * | `arguments` | 函数参数（变量试算必须为空）；最多 16 项，只收数值/文本/布尔 |
 *
 * `arguments` 的下标与函数 `params` **按位置**对应（Kotlin 那边也是位置语义）：
 * 求值器把每个参数包成一个临时内部变量，再拼成 `code(a, b, c)` 的表达式。
 */
export interface ScadaPreviewInput {
  readonly resource: ScadaResourceSave
  readonly arguments: readonly unknown[]
}

/**
 * `POST /iot/scada-asset/control-preview` 的请求体（Kotlin `ScadaControlPreviewInput`）。
 *
 * 与 {@link ScadaPreviewInput} 的差别是**它试算的是已保存的控制逻辑**，不是草稿：
 *
 * | 字段 | 语义 |
 * | --- | --- |
 * | `assetId` | 已保存的 `CONTROL_LOGIC` 资产 id（不是 code：未保存的草稿没有 id） |
 * | `expectedRevision` | 那个资产的修订（乐观锁；与 `PUT /resource` 同一句 409） |
 * | `mode` | `fbd`（功能块图）或 `sfc`（顺序功能图）—— 一份文档里两张图，试算只跑一张 |
 * | `state` | SFC 的临时状态（哪几步活着、各自何时开始、告警位）；`null` = 从头跑 |
 * | `singleStep` | 单步执行（SFC 只推进一个转换） |
 *
 * `state` 与 `singleStep` **不落库**：试算的临时状态永远由调用方带着来回传，
 * 服务端不记「上一次跑到哪一步」。Kotlin 注释「临时状态不持久化」就是这条。
 */
export interface ScadaControlPreviewInput {
  readonly assetId: string
  readonly expectedRevision: string
  readonly mode: string
  readonly state?: Record<string, unknown> | null
  readonly singleStep: boolean
}

/**
 * 一次试算的结果（Kotlin `ScadaPreviewResult`）。
 *
 * `value` 是**任意 JSON 标量**：变量试算给标量，函数试算给返回类型的值，
 * 控制逻辑试算给一个对象（FBD 的 `{ outputs, state }` / SFC 的推进结果）。
 * 所以这里是 `unknown` 而不是 `number | string | boolean` —— 收紧会让
 * `/control-preview` 只能靠类型断言塞进去。
 *
 * `inputs` 是这次求值**真的读到**的位号读数（按依赖顺序）：试算面板用它显示
 * 「算了哪几个位号、各自质量如何」。求值失败时它是 `[]`（`previewResource` 的
 * catch 分支），因为那时连依赖都没走完。
 */
export interface ScadaPreviewResult {
  readonly value: unknown
  readonly quality: string
  /**
   * 这个值的采样时刻（epoch 毫秒），**总是有值**。
   *
   * 求值器在每条失败路径上都会把它填成一个有限数（`cause.sampledAt ?? now`），
   * 所以这里不写成 `sampledAt?`：写成可缺省会让前端 `ResourcePreviewView.sampledAt: number`
   * 在类型上不成立，而那一位是「这份值有多旧」的唯一依据。
   */
  readonly sampledAt: number
  readonly message?: string
  readonly inputs: readonly ScadaVariableReading[]
}

/**
 * 试算的完整响应（Kotlin `ScadaPreviewView`）。
 *
 * `tenantRevision` 是**试算当时**的聚合修订：前端拿它与自己手里的对比，
 * 不一致说明「你看到的资产库已经变了，这次试算的结论可能不是你以为的那份」——
 * 它不阻断任何东西，只是让那句提示有依据。
 *
 * `evaluatedAt` 是服务端算这次求值时用的 `now`（epoch 毫秒）。它与
 * `result.sampledAt` 的差就是「这份采样有多旧」，而这个差值必须由**同一个时钟**
 * 算出：让客户端 `Date.now()` 参与会得到一个含网络往返与两端时钟偏差的假陈旧。
 */
export interface ScadaPreviewView {
  readonly tenantRevision: string
  readonly evaluatedAt: number
  readonly result: ScadaPreviewResult
}

// ---------------------------------------------------------------------------
// 画面运行态动作：`POST /actions`
// ---------------------------------------------------------------------------

/**
 * 画面运行态动作的六种类型（Kotlin `ScadaRuntimeActionType`）。
 *
 * | 类型 | TS 宿主现在能不能执行 |
 * | --- | --- |
 * | `SET_VARIABLE` | **能**：改内部变量的当前值，走资产事务 |
 * | `WRITE_INPUT` | **能**（间接）：把画面交互输入先归一化，再落成上面两种之一 |
 * | `WRITE_DEVICE` | **不能**：要设备会话（plc4x / mqtt 的真实连接） |
 * | `RUN_FLOW` | **不能**：要流程引擎（R3.52） |
 * | `RUN_SCRIPT` | **不能**：要流程引擎里的脚本动作 |
 * | `HTTP_REQUEST` | **不能**：要 HTTP 动作网关与调用者令牌透传 |
 *
 * 「能不能」这件事在这里写成四个显式失败分支而不是「悄悄跳过」：只实现一半会让
 * 「画面动作能用了」这句话在其余分支上是假的，而用户点下去看到的是内部错误——
 * 比 404 更难查（见 `backend/asset-action.ts` 的说明）。
 */
export type ScadaRuntimeActionType =
  | 'WRITE_INPUT'
  | 'WRITE_DEVICE'
  | 'SET_VARIABLE'
  | 'RUN_FLOW'
  | 'RUN_SCRIPT'
  | 'HTTP_REQUEST'

/**
 * 画面交互输入的**安全作用域**（Kotlin `ScadaSecurityRequest`）。
 *
 * 它不是「客户端自报目标」，而是「客户端声明自己知道这次写的是哪个点」：
 * 服务端拿它与已保存画面里那个图形的绑定逐字比对（`screenCode:shapeId`），
 * 缺一项就是 `交互输入缺少匹配的 POINT/write 安全作用域`。
 * 这一条挡的是「前端伪造 shapeId 去写别的图元绑的点」。
 */
export interface ScadaSecurityRequest {
  readonly scope: string
  readonly action: string
  readonly target: string
}

/**
 * `POST /iot/scada-asset/actions` 的请求体（Kotlin `ScadaRuntimeActionInput`）。
 *
 * 六个目标字段**按 `type` 二选一**，不是「都可选」：
 *
 * | `type` | 必填 |
 * | --- | --- |
 * | `WRITE_INPUT` | `screenCode` + `shapeId` + `security`（`value` 可空，由输入定义判） |
 * | `SET_VARIABLE` | `target`（变量标识） |
 * | `WRITE_DEVICE` | `target`（`deviceId.propertyKey`） |
 * | `RUN_FLOW` | `flowKey` |
 * | `RUN_SCRIPT` | `scriptCode` |
 * | `HTTP_REQUEST` | `apiKey` 或 `target`（二选一，两个都给是 400） |
 *
 * 必填项缺席时由 service 回 `X 不能为空或过长` —— 那条判据在**服务层**而不是
 * 适配层，因为不同 `type` 的必填集不同，写成「六选一必须有」会把
 * 「`SET_VARIABLE` 没给 target」变成「请求体格式错误」。
 */
export interface ScadaRuntimeActionInput {
  readonly type: ScadaRuntimeActionType
  readonly target?: string | null
  readonly apiKey?: string | null
  readonly value?: unknown
  readonly flowKey?: string | null
  readonly scriptCode?: string | null
  readonly screenCode?: string | null
  readonly shapeId?: string | null
  readonly security?: ScadaSecurityRequest | null
}

/**
 * 动作执行结果（Kotlin `ScadaRuntimeActionResult`）。
 *
 * `status` 恒 `COMPLETED`：Kotlin 那个数据类有默认值且没有第二条赋值路径 ——
 * 「失败」一律是抛异常（→ 信封 400/403/500），不是回一个 `FAILED` 状态。
 * 前端 `ProjectDrawing.vue` 只看 `priority` 与 `output`，`status` 从不分支。
 *
 * `priority` 只在 `WRITE_INPUT` 上有值（来自图形的 `input.priority`）：
 * 它是「这次写入的优先级」，前端拿它拼提示语。
 */
export interface ScadaRuntimeActionResult {
  readonly type: ScadaRuntimeActionType
  readonly status: string
  readonly output: unknown
  readonly priority?: number
}

// ---------------------------------------------------------------------------
// 流程执行：`POST /flows/{code}/run`
// ---------------------------------------------------------------------------

/**
 * `POST /iot/scada-asset/flows/{code}/run` 的请求体（Kotlin `ScadaFlowRunInput`）。
 *
 * 只有一个字段、且有默认值 `= emptyMap()`：缺键是合法的「不带初始变量跑一遍」。
 * 这不是「宽容」—— 前端 `scada-ui/shared/api.ts:225` 的
 * `run(code, input)` 一定带 `{ input }`，但空体也必须能跑，因为「跑一个
 * 只有 `INJECT` 节点的流程」不需要任何入参。
 *
 * 值类型是 `Record<string, unknown>` 而不是「标量表」：流程变量可以是数组或对象
 * （`WS_OUT` 节点会把它们原样搬进 `outputs`），而服务端一个字节都不解释它们。
 */
export interface ScadaFlowRunInput {
  readonly input?: Readonly<Record<string, unknown>> | null
}

/**
 * 一条流程运行日志（Kotlin `ScadaFlowRunLog` 逐字同形）。
 *
 * 三个字段都必填，与 Kotlin 的非空数据类一致：
 *
 * | 字段 | 来源 |
 * | --- | --- |
 * | `nodeId` | 产生这条日志的节点标识 |
 * | `level` | `DEBUG`（进入每个节点时）/ `INFO`（`LOG` 节点缺省）/ 用户给的值 |
 * | `message` | `执行节点 <name>` / `LOG` 节点的 `message`（缺省 `流程日志`）/ 写入设备那句 |
 *
 * 顺序就是执行顺序（`logs` 是追加的），前端按它渲染时间线 —— **不要重排**：
 * `visit()` 是深度优先，重排会让「先进入 A 再进入 B」变成随机。
 */
export interface ScadaFlowRunLog {
  readonly nodeId: string
  readonly level: string
  readonly message: string
}

/**
 * 流程执行结果（Kotlin `ScadaFlowRunView`）。
 *
 * `state` 恒 `'COMPLETED'`：与 {@link ScadaRuntimeActionResult} 的 `status` 同一条
 * 理由 —— 失败一律抛异常，没有第二种状态。
 *
 * `flowKey` 是**请求里的** `code`（不是资产 id）：前端 `run(code, input)` 拿它对齐
 * 「刚才跑的是哪一个」，而 id 在编辑器里从不出现。
 *
 * `outputs` 只有被节点显式写过的变量（`INJECT` / `FUNCTION` / `DEVICE_READ` /
 * `WS_OUT` / `SCRIPT` 五类写它）。**不是**「全部变量」：`values` 里还有从
 * `input` 铺进来的那些，回显它们会让「这个流程产出了什么」与「我传进去了什么」
 * 混成一团。
 */
export interface ScadaFlowRunView {
  readonly flowKey: string
  readonly state: string
  readonly outputs: Readonly<Record<string, unknown>>
  readonly logs: readonly ScadaFlowRunLog[]
}
