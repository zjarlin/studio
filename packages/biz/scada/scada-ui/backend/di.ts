/**
 * 组态装配壳的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@ui-kit/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 四个服务对应四块关注点：
 *   * `ScadaWorkspaceService` —— 画面回收站 + 工程包导入导出（改的是工程）；
 *   * `ScadaDeviceWorkspaceService` —— 设备装配、观测、写入（改的是现场）；
 *   * `ScadaFlowService` —— 流程资产端口（形状由 `FlowEditor` 定义）；
 *   * `ScadaWorkshopService` —— AI 整理、查询向导、发布页菜单登记。
 * 它们共用一个前缀，但失败时的用户可见后果不同，所以不合并。
 */
import type { FlowDocument } from '@scada-kernel/flow/flow-graph.mjs'
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import type {
    ArchivedFlow,
    FlowApi,
    FlowAsset,
    FlowSummary
} from '@zjarlin/scada-flow/types'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import {
    ScadaDeviceWorkspaceService,
    ScadaFlowService,
    ScadaWorkshopService,
    ScadaWorkspaceService,
    type ArchivedAssetPage,
    type AssemblyOperationView,
    type AssemblyView,
    type BundleDocument,
    type BundlePlanView,
    type DeviceAssetView,
    type DeviceObservationView,
    type DeviceSampleView,
    type PageMenuEntry,
    type QueryRequestView,
    type ScadaAssetStateView
} from '../shared/index.ts'

/** 装配端点统一带设备标识；查询串的拼接只在这里做一次。 */
const assemblyBase = (deviceId: string) => `/iot/device/assembly?id=${encodeURIComponent(deviceId)}`

@Single(ScadaWorkspaceService)
export class HttpScadaWorkspaceService extends ScadaWorkspaceService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    archivedViews(page: number, pageSize: number) {
        return this.request.get<ArchivedAssetPage>({
            url: '/iot/scada-asset/archived',
            params: { kind: 'SCREEN', pageNo: page, pageSize }
        })
    }

    restoreView(id: string, expectedRevision: string) {
        return this.request.post<ScadaAssetStateView>({
            url: '/iot/scada-asset/restore-resource',
            data: { id, expectedRevision }
        })
    }

    previewBundle(payload: BundleDocument, overwrite: boolean) {
        return this.request.post<BundlePlanView>({
            url: '/iot/scada-asset/bundle/preview',
            params: { overwrite },
            data: payload
        })
    }

    importBundle(payload: BundleDocument, overwrite: boolean) {
        return this.request.post<{ created: number; skipped: number }>({
            url: '/iot/scada-asset/bundle',
            params: { overwrite },
            data: payload
        })
    }

    exportBundle() {
        return this.request.get<BundleDocument>({ url: '/iot/scada-asset/bundle' })
    }
}

@Single(ScadaDeviceWorkspaceService)
export class HttpScadaDeviceWorkspaceService extends ScadaDeviceWorkspaceService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    devices(params: { pageNo: number; pageSize: number; keyword?: string }) {
        return this.request.get<{ list: DeviceAssetView[]; total: number }>({
            url: '/iot/device/page',
            params: {
                pageNo: params.pageNo,
                pageSize: params.pageSize,
                deviceName: params.keyword?.trim() || undefined
            }
        })
    }

    createDevice(name: string) {
        return this.request.post<DeviceAssetView>({
            url: '/iot/device/create',
            data: { name, status: 1, deviceStatus: 0 }
        })
    }

    async removeDevice(id: string) {
        await this.request.delete({ url: '/iot/device/delete', params: { id } })
    }

    assembly(deviceId: string) {
        return this.request.get<AssemblyView>({ url: assemblyBase(deviceId) })
    }

    async saveAssembly(deviceId: string, configuration: Record<string, unknown>) {
        await this.request.put({ url: assemblyBase(deviceId), data: configuration })
    }

    latest(deviceId: string) {
        return this.request.get<DeviceObservationView[]>({ url: `${assemblyBase(deviceId)}/latest` })
    }

    history(deviceId: string, pageNo: number, pageSize: number) {
        return this.request.get<{ list: DeviceObservationView[]; total: number }>({
            url: `${assemblyBase(deviceId)}/history-page`,
            params: { pageNo, pageSize }
        })
    }

    operations(deviceId: string) {
        return this.request.get<AssemblyOperationView[]>({ url: `${assemblyBase(deviceId)}/operations` })
    }

    async read(deviceId: string) {
        await this.request.post({ url: `${assemblyBase(deviceId)}/read` })
    }

    async stop(deviceId: string) {
        await this.request.post({ url: `${assemblyBase(deviceId)}/stop` })
    }

    async write(deviceId: string, sample: DeviceSampleView, value: unknown) {
        const current = await this.assembly(deviceId)
        return this.request.post<AssemblyOperationView>({
            url: `${assemblyBase(deviceId)}/write`,
            data: {
                requestKey: crypto.randomUUID(),
                expectedRevision: current.revision,
                key: sample.key,
                value
            }
        })
    }

    publishModel(key: string, document: string) {
        return this.request.post<{ id: string }>({
            url: '/iot/device/assembly/models',
            data: { key, document }
        })
    }
}

@Single(ScadaFlowService)
export class HttpScadaFlowService extends ScadaFlowService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    api(): FlowApi {
        return {
            list: () => this.request.get<FlowSummary[]>({ url: '/iot/scada-asset/flows' }),
            get: (code) =>
                this.request.get<FlowAsset>({ url: `/iot/scada-asset/flows/${encodeURIComponent(code)}` }),
            save: async (payload) => {
                const state = await this.request.put<ScadaAssetStateView>({
                    url: '/iot/scada-asset/resource',
                    data: {
                        ...(payload.id ? { id: payload.id } : {}),
                        expectedRevision: payload.revision,
                        code: payload.code,
                        name: payload.name,
                        kind: 'FLOW',
                        content: payload.document
                    }
                })
                const saved = state.assets.find(
                    (asset) => asset.kind === 'FLOW' && asset.code === payload.code
                )
                if (!saved) throw new Error(`流程保存后未返回资产：${payload.code}`)
                return { id: saved.id, revision: saved.revision }
            },
            archive: async (id, revision) => {
                await this.request.post({
                    url: '/iot/scada-asset/delete-resource',
                    data: { id, expectedRevision: revision }
                })
            },
            archived: (page) =>
                this.request.get<{ list: ArchivedFlow[]; total: number | string }>({
                    url: '/iot/scada-asset/archived',
                    params: { kind: 'FLOW', pageNo: page, pageSize: 20 }
                }),
            restore: async (id, revision) => {
                const state = await this.request.post<ScadaAssetStateView>({
                    url: '/iot/scada-asset/restore-resource',
                    data: { id, expectedRevision: revision }
                })
                const restored = state.assets.find((asset) => asset.id === id && asset.kind === 'FLOW')
                if (!restored) throw new Error('流程恢复后未返回资产')
                return {
                    id: restored.id,
                    code: restored.code,
                    name: restored.name,
                    revision: restored.revision,
                    // 资产内容是不透明 JSON：流程文档的形状由 `flow-graph.mjs` 校验，
                    // 这里只做一次「已知键」收窄，不在装配壳里再镜像一份流程结构。
                    content: restored.content.flowGraph as unknown as FlowDocument
                }
            },
            run: (code, input) =>
                this.request.post<{ outputs?: Record<string, unknown> }>({
                    url: `/iot/scada-asset/flows/${encodeURIComponent(code)}/run`,
                    data: { input }
                })
        }
    }
}

@Single(ScadaWorkshopService)
export class HttpScadaWorkshopService extends ScadaWorkshopService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    refineCurl(curl: string) {
        return this.request.post<Record<string, unknown>>({
            url: '/agent/structured-output',
            timeout: 180000,
            data: { agentCode: 'scadaApiCurl', input: { curl } }
        })
    }

    query(request: QueryRequestView) {
        return this.request.get({ url: request.path, params: request.query })
    }

    /**
     * 菜单登记：先查再建。
     *
     * 比较的是 `path`：同一个发布页重复点「加入菜单」只应提示已存在，
     * 而不是多出一条同名菜单（权限位相同，重复行会让授权页出现两份）。
     */
    async ensurePageMenu(entry: PageMenuEntry) {
        const menus = await this.request.get<Array<{ path: string }>>({
            url: '/system/menu/list'
        })
        if (menus.some((menu) => menu.path === entry.path)) return false
        await this.request.post({
            url: '/system/menu/create',
            data: {
                name: entry.name,
                type: 2,
                sort: 0,
                parentId: 0,
                path: entry.path,
                component: entry.component,
                permission: entry.permission,
                status: 1,
                visible: true,
                keepAlive: false,
                alwaysShow: true,
                icon: 'ep:document'
            }
        })
        return true
    }
}
