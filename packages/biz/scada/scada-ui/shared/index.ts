/**
 * 组态装配壳的对外契约。
 *
 * 装配壳不是「又一个业务包」，它管的是**工程工作台**这一层的事：画面回收站、工程包
 * 导入导出、发布页的菜单登记、流程资产端口，以及设备工作台的装配与观测。
 * 这些调用的共同点是「端点只有宿主知道」——画布内核、运行器、流程编辑器都只声明意图。
 *
 * 所以这里回答三件事：
 *   1. 工作台/发布对话框/设备控制台用到的载荷长什么样；
 *   2. 页面（`.vue`）向谁要数据——抽象类就是运行时 token；
 *   3. 默认实现在 `shared/api.ts`，传输层从容器取（`HOST_REQUEST_CLIENT`）；
 *      验收脚本与演示宿主换一个 `@Single(...)` 实现即可，页面一行不改。
 *
 * 与 `@zjarlin/scada-runtime/shared` 的分工：那边是「运行态资产与读数」，这边是
 * 「工程工作台的装配动作」。两边都会打 `/iot/scada-asset/*`，但失败语义不同
 * （那边是「画不出来」，这边是「改不动工程」），所以不合并成一个巨型服务。
 */
import type { ScadaResource } from '@scada-host/workspace/view-store'
import type { FlowApi } from '@zjarlin/scada-flow/types'

export type { FlowApi } from '@zjarlin/scada-flow/types'

/** 回收站/版本历史里的一条资产；`revision` 用于乐观锁。 */
export interface ArchivedAssetView {
    id: string
    code: string
    name: string
    revision: string
}

/** 回收站一页；`total` 可能是 Long 序列化后的字符串。 */
export interface ArchivedAssetPage {
    list: ArchivedAssetView[]
    total: number | string
}

/** 资产恢复后后端回写的整库，页面据此重建选中态。 */
export interface ScadaAssetStateView {
    assets: ScadaResource[]
}

/** 设备工作台左侧列表的一行。 */
export interface DeviceAssetView {
    id: string | number
    name: string
}

/** 一次采集样本：键、值与质量位。 */
export interface DeviceSampleView {
    key: string
    value: unknown
    quality: string
    sourceTimeMillis?: number
}

/** 一条观测记录（最新读数与历史回放共用同一种形状）。 */
export interface DeviceObservationView {
    id: string
    sampledAt: string
    sample: DeviceSampleView
}

/** 一次写入/停止等装配操作的回执。 */
export interface AssemblyOperationView {
    id: string
    requestKey: string
    key: string
    state: string
    kind: string
    createdAt: string
}

/** 物模型配置：属性表由后端校验，页面只读渲染与整段保存。 */
export interface AssemblyConfigurationView {
    enabled: boolean
    [key: string]: unknown
}

/** 设备装配视图：配置 + 并发修订号。 */
export interface AssemblyView {
    revision: string
    configuration: AssemblyConfigurationView
}

/** 工程包导入的差异计划条目。 */
export interface BundlePlanItemView {
    code: string
    name: string
    kind: string
    action: string
    reason?: string | null
}

export interface BundleConflictView {
    code: string
    name: string
    reason: string
}

/** 工程包导入预演结果：先看清将新建/更新/跳过/冲突什么，再决定是否提交。 */
export interface BundlePlanView {
    revision: string
    items: BundlePlanItemView[]
    creates: number
    updates: number
    skipped: number
    conflicts: BundleConflictView[]
    canImport: boolean
}

/** 工程包导出：整包内容由后端拼装，页面只负责落盘。 */
export type BundleDocument = Record<string, unknown>

/** 发布页的菜单入口：登记一次，后续名称/排序/授权沿用现有菜单管理。 */
export interface PageMenuEntry {
    name: string
    path: string
    component: string
    permission: string
}

/** 查询向导要跑的一条只读请求：路径与查询参数都由纯函数算出。 */
export interface QueryRequestView {
    path: string
    query: Record<string, string>
}

/**
 * 工程工作台服务（画面回收站与工程包）。
 *
 * 与「画面本身」的读写分开：画面内容走 `scada-host` 的视图存储，这里只做
 * 「工程被删掉怎么捡回来、工程能不能搬走」这类维护动作。
 */
export abstract class ScadaWorkspaceService {
    /** 回收站一页（画面）。 */
    abstract archivedViews(page: number, pageSize: number): Promise<ArchivedAssetPage>

    /** 从回收站恢复一张画面，返回恢复后的整库。 */
    abstract restoreView(id: string, expectedRevision: string): Promise<ScadaAssetStateView>

    /** 工程包导入预演：比对位号标识与冲突。 */
    abstract previewBundle(payload: BundleDocument, overwrite: boolean): Promise<BundlePlanView>

    /** 提交工程包导入。 */
    abstract importBundle(
        payload: BundleDocument,
        overwrite: boolean
    ): Promise<{ created: number; skipped: number }>

    /** 导出整包内容（页面负责落盘）。 */
    abstract exportBundle(): Promise<BundleDocument>
}

/**
 * 设备工作台服务：左侧设备列表 + 右侧装配/观测/操作。
 *
 * 端点与 `iot-device` 的资产包同源，但这里要的是「装配与运行」那半边：
 * 资产 CRUD 失败是「保存不了」，装配失败是「这台设备跑不起来」，提示口径不同。
 */
export abstract class ScadaDeviceWorkspaceService {
    abstract devices(params: {
        pageNo: number
        pageSize: number
        keyword?: string
    }): Promise<{ list: DeviceAssetView[]; total: number }>

    abstract createDevice(name: string): Promise<DeviceAssetView>

    abstract removeDevice(id: string): Promise<void>

    abstract assembly(deviceId: string): Promise<AssemblyView>

    abstract saveAssembly(deviceId: string, configuration: Record<string, unknown>): Promise<void>

    /** 最新读数：每个点位一条。 */
    abstract latest(deviceId: string): Promise<DeviceObservationView[]>

    /** 历史一页；页码与页大小由调用方给。 */
    abstract history(
        deviceId: string,
        pageNo: number,
        pageSize: number
    ): Promise<{ list: DeviceObservationView[]; total: number }>

    /** 装配操作日志。 */
    abstract operations(deviceId: string): Promise<AssemblyOperationView[]>

    abstract read(deviceId: string): Promise<void>

    abstract stop(deviceId: string): Promise<void>

    abstract write(
        deviceId: string,
        sample: DeviceSampleView,
        value: unknown
    ): Promise<AssemblyOperationView>

    /**
     * 发布物模型：`document` 是已序列化的 JSON 文本。
     *
     * **不传标识**：新模型的键由服务端按文档 `title` 派生，已有模型沿用库里的键，
     * 客户端传什么都会被忽略。留一个 `key` 参数只会让人以为它能改标识。
     */
    abstract publishModel(document: string): Promise<{ id: string }>
}

/**
 * 流程资产端口。
 *
 * 形状直接沿用 `FlowEditor` 已经定义的 `FlowApi`：编辑器早就只依赖这个接口，
 * 缺的只是「默认实现别再 import 模块级请求门面」。
 */
export abstract class ScadaFlowService {
    abstract api(): FlowApi
}

/**
 * 工作台侧边能力：AI 整理、查询向导、发布页菜单登记。
 *
 * 三件事都不是「工程资产」，但都只有宿主知道端点；合在一个 token 里是因为它们
 * 都属于「工作台上的小动作」，换宿主时通常一起换（演示宿主全给固定回复）。
 */
export abstract class ScadaWorkshopService {
    /** 接口库的 AI 整理：把 curl 变成结构化接口描述。 */
    abstract refineCurl(curl: string): Promise<Record<string, unknown>>

    /** 查询向导的只读请求。 */
    abstract query(request: QueryRequestView): Promise<unknown>

    /** 发布页菜单是否已存在；不存在则登记。返回是否新建。 */
    abstract ensurePageMenu(entry: PageMenuEntry): Promise<boolean>
}
