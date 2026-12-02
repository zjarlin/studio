/**
 * 运行态功能包的对外契约。
 *
 * 这里回答三件事：
 *   1. 运行态页面读写的「变量/函数资产」长什么样（`VariableRuntime`、`VariableTablePlan`、
 *      `VariableHistoryRow`、回收站条目与历史版本）；
 *   2. 数据绑定与图表取数要的端口形状（沿用 `scada-kernel` 的 `DataBindingPorts`）；
 *   3. 页面能向它要什么——`ScadaRuntimeService` / `ScadaAssetService` 抽象类就是页面唯一入口。
 *
 * 传输层是宿主的装配细节：默认实现在 `shared/api.ts`（`@inject(HOST_REQUEST_CLIENT)`），
 * 换宿主（浏览器资产网关、Electron 桌面端、内存桩）只换 provider，页面一行不改。
 */
import type {
    ScadaResource,
    ScadaResourceInput,
    VariableReading
} from '@scada-host/workspace/view-store'
import type { DrawingObservation } from '@scada-kernel/graphics/runtime.mjs'
import type { DataBindingPorts } from '@scada-kernel/project-assets/data-binding.mjs'

export type {
    ScadaResource,
    ScadaResourceInput,
    VariableReading
} from '@scada-host/workspace/view-store'
export type { DrawingObservation } from '@scada-kernel/graphics/runtime.mjs'
export type {
    DataBindingPorts,
    DataBindingReading, DataSource
} from '@scada-kernel/project-assets/data-binding.mjs'

/** 资产种类：与后端 `scada_asset.kind` 一致。 */
export type ScadaAssetKind = ScadaResource['kind']

/** 资产保存结果：后端整库回写，页面据 `assets` 重建选中态。 */
export interface ScadaAssetStateView {
    assets: ScadaResource[]
}

/** 回收站条目：`revision` 用于乐观锁恢复。 */
export interface ArchivedAssetView {
    id: string
    code: string
    name: string
    kind: ScadaAssetKind
    revision: string
}

/** 回收站一页；`total` 可能是 Long 序列化后的字符串。 */
export interface ArchivedAssetPage {
    list: ArchivedAssetView[]
    total: number | string
}

/** 变更历史里的单条资产版本（恢复旧版本时按它重写内容）。 */
export interface AssetVersionView {
    assetId: string
    code: string
    name: string
    kind: ScadaAssetKind
    content: ScadaResource['content']
}

/**
 * 变量运行控制：采集开关、周期、历史保留。
 *
 * `status` 由后端给出（`RUNNING` / `STOPPED` / `WAITING`…），页面只按值渲染文案，
 * 所以这里用 `string` 而不是枚举——它是展示字段，不参与状态流转判断。
 */
export interface VariableRuntime {
    revision: string
    enabled: boolean
    intervalMillis: number
    historyEnabled: boolean
    retentionDays: number
    lastRunAt?: number
    status: string
    values: VariableReading[]
    errors: string[]
}

/** 运行控制的写入载荷；`expectedRevision` 是乐观锁。 */
export interface VariableRuntimeWrite {
    expectedRevision: string
    enabled: boolean
    intervalMillis: number
    historyEnabled: boolean
    retentionDays: number
}

/** 变量历史一页。 */
export interface VariableHistoryRow {
    id: string
    configurationRevision: string
    sampledAt?: number
    recordedAt: number
    value: number | string | boolean | null
    quality: string
    message?: string
}

export interface VariableHistoryPage {
    list: VariableHistoryRow[]
    total: number | string
}

/** 变量历史查询：时间窗与分页都由页面给出。 */
export interface VariableHistoryQuery {
    assetId: string
    from: number
    to: number
    pageNo: number
    pageSize: number
}

/** 变量点表（TSV 文本）预览：提交前先校验，不写库。 */
export interface VariableTableRowPlan {
    line: number
    code: string
    name: string
    action: string
}

export interface VariableTableIssue {
    line: number
    code?: string | null
    message: string
}

export interface VariableTablePlan {
    revision: string
    rows: VariableTableRowPlan[]
    issues: VariableTableIssue[]
    creates: number
    updates: number
    unchanged: number
    deleted: number
    invalid: number
    canSave: boolean
}

/** 点表输入的两种动作：先 `plan` 拿差异，再用 `save` 落库。 */
export interface VariableTablePlanInput {
    text: string
    deleteMissing: boolean
}

export interface VariableTableSaveInput extends VariableTablePlanInput {
    expectedRevision: string
}

/** 函数试算结果：`input` 是函数声明里的参数表。 */
export interface ResourcePreviewView {
    value: number | string | boolean | null
    quality: string
    sampledAt: number
    message?: string
    inputs: VariableReading[]
}

export interface ResourcePreviewResult {
    tenantRevision: string
    evaluatedAt: number
    result: ResourcePreviewView
}

/** 可绑定的数据资源（运行期 CRUD 资源清单的精简形状：页面只要编码与中文名）。 */
export interface ResourceOptionView {
    code: string
    label: string
}

/**
 * 运行期 CRUD 资源的元数据：数据绑定编辑器只用到三块。
 *
 * 完整定义（列、分组、菜单、表名）属于 `@zjarlin/runtime-crud-ui` 的 `MetadataDocument`；
 * 这里刻意只收敛绑定需要的字段，避免运行态包为了一个下拉把整个 CRUD 契约搬过来。
 */
export interface ResourceMetadataView {
    option: { rowKey?: string;[key: string]: unknown }
    permissions: { read: boolean;[key: string]: unknown }
    [key: string]: unknown
}

/** 资源列表一页；`total` 可能是 Long 序列化后的字符串。 */
export interface ResourceRowPage {
    list: Record<string, unknown>[]
    total: number | string
}

/** 设备下拉项：绑定点位时用。 */
export interface DeviceOptionView {
    id: string | number
    name: string
}

/** 设备的组件点位键（取的是装配配置里的属性名）。 */
export interface DevicePointView {
    key: string
}

/** 画面动作：图元事件最终落到后端 `POST /iot/scada-asset/actions`。 */
export interface ScadaActionOutcome {
    priority?: number
    output?: unknown
}

/**
 * 运行态取数：变量/函数资产之外的「运行期数据面」。
 *
 * 分成一个服务而不是塞进 `ScadaAssetService`：资产服务负责写库（回收站、点表、试算），
 * 这个服务负责读取运行期状态（设备下拉、组件点位、点位历史、画面动作），
 * 两者的失败语义不同，页面也不在同一个生命周期里用它们。
 */
export abstract class ScadaRuntimeService {
    /** 绑定要的取数端口（元数据 / 资源页 / 设备历史页）。 */
    abstract bindingPorts(): DataBindingPorts

    /** 变量运行控制状态。 */
    abstract runtime(): Promise<VariableRuntime>

    /** 写运行控制；返回写后的状态（含新修订）。 */
    abstract saveRuntime(input: VariableRuntimeWrite): Promise<VariableRuntime>

    /** 变量历史一页。 */
    abstract history(query: VariableHistoryQuery): Promise<VariableHistoryPage>

    /** 可绑定的数据资源清单：数据绑定编辑器的下拉来源。 */
    abstract resources(): Promise<ResourceOptionView[]>

    /** 资源元数据（列定义、主键与读权限）。 */
    abstract resourceMetadata(code: string): Promise<ResourceMetadataView>

    /** 资源列表一页；`params` 已含分页与主键精确匹配条件。 */
    abstract resourcePage(code: string, params: Record<string, unknown>): Promise<ResourceRowPage>

    /** 设备下拉：按名称模糊检索前 50 条。 */
    abstract devices(keyword?: string): Promise<DeviceOptionView[]>

    /** 设备的组件点位（装配配置里的属性键）。 */
    abstract devicePoints(id: string): Promise<DevicePointView[]>

    /** 设备最近一次采样；形状沿用画布运行态读数（`DrawingObservation`）。 */
    abstract latestObservations(id: string): Promise<DrawingObservation[]>

    /** 画面动作（脚本 / 流程 / 写设备 / 写变量 / 外部 HTTP）。 */
    abstract action(payload: Record<string, unknown>): Promise<ScadaActionOutcome>
}

/**
 * 页面控件的数据来源标识。
 *
 * `product` / `device` 走 `iot-*` 专用端点（左树右表、按产品收窄、分类树）；
 * 其余标识走 `runtime-crud/<code>` 通用资源端点。判别与拼路径的规则只有一份，
 * 在 `shared/page-source.mjs`（纯函数，有本机用例），这里不再写死成联合类型：
 * 每加一个来源就改一次类型定义，等于把「加页面」变成「改平台」。
 */
export type PageDataSource = string

/** 兼容旧名：历史调用点按「来源种类」写，语义就是来源标识。 */
export type PageDataSourceKind = PageDataSource

/**
 * 页面控件数据面。
 *
 * 画面里的树/查询栏/表格/表单图元（`page-widgets`）只声明「哪个来源、第几页、
 * 什么条件」，端点与传输归这里。它不改画面资产，也不读运行期读数，所以独立成一个服务：
 * 换宿主时（演示数据、只读大屏）常常只要换它一个。
 */
export abstract class ScadaPageDataService {
    /** 列表一页；`params` 已含分页与来源级查询条件。 */
    abstract page(kind: PageDataSource, params: Record<string, unknown>): Promise<unknown>

    /**
     * 来源的列/表单/查询字段定义。
     *
     * 通用资源（`runtime-crud/<code>`）的列定义只有后端知道：登记表里存着中文名、
     * 枚举、必填与只读位。没有这一条，每张页面都得在画布上手抄一遍列，
     * 「加一个页面」就又变回「改一次图纸」。
     *
     * `iot-*` 来源没有这个端点（它们的字段在 `page-widgets.mjs` 里内置），实现返回 `undefined`。
     */
    abstract metadata(kind: PageDataSource): Promise<ResourceMetadataView | undefined>

    /**
     * 分类树（筛选栏的分类下拉来源）；保留接口原树，归一化只在筛选栏控件做一次。
     *
     * 通用资源没有分类维度，实现应返回空数组而不是打一个必然 404 的请求。
     */
    abstract categories(kind: PageDataSource): Promise<unknown[]>

    /**
     * 新增一条；返回后端回写的记录。
     *
     * `config` 是**出图元节点**的配置：写路径可能由资产用 `writePath` 指到具体业务端点
     * （见 `shared/page-source.mjs` 的 `normalizeWritePath()`）。不传时走
     * `runtime-crud/<code>/create`。
     */
    abstract create(kind: PageDataSource, data: Record<string, unknown>, config?: Record<string, unknown>): Promise<unknown>

    /** 更新一条；`config` 同 {@link ScadaPageDataService.create}。 */
    abstract update(kind: PageDataSource, data: Record<string, unknown>, config?: Record<string, unknown>): Promise<unknown>

    /** 删除一条；`config` 同 {@link ScadaPageDataService.create}（`remove` 那一位）。 */
    abstract remove(kind: PageDataSource, id: string | number, config?: Record<string, unknown>): Promise<void>
}

/**
 * 变量与函数资产的写库操作。
 *
 * 与 `ScadaRuntimeService` 分家的理由同上：这里是「改资产」，走的是整库回写 + 乐观锁，
 * 页面关心的是「保存成功没有、回收站里还有什么」，不是运行期读数。
 */
export abstract class ScadaAssetService {
    /** 回收站一页（按资产种类过滤）。 */
    abstract archived(kind: ScadaAssetKind, pageNo: number, pageSize: number): Promise<ArchivedAssetPage>

    /** 从回收站恢复一个资产；返回恢复后的整库。 */
    abstract restore(id: string, expectedRevision: string): Promise<ScadaAssetStateView>

    /** 变更历史里的单条版本内容。 */
    abstract version(changeId: string, assetId: string): Promise<AssetVersionView>

    /** 变量/函数点表：先算差异计划，提交时再落库。 */
    abstract planVariableTable(kind: 'VARIABLE' | 'FUNCTION', input: VariableTablePlanInput): Promise<VariableTablePlan>

    abstract saveVariableTable(kind: 'VARIABLE' | 'FUNCTION', input: VariableTableSaveInput): Promise<ScadaAssetStateView>

    /** 读取当前租户导出的点表文本。 */
    abstract variableTable(kind: 'VARIABLE' | 'FUNCTION'): Promise<string>

    /** 函数/变量试算（不落库）。 */
    abstract preview(resource: ScadaResourceInput, args: (number | string | boolean)[]): Promise<ResourcePreviewResult>
}

