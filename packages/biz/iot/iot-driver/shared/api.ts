/**
 * 驱动功能包的 HTTP 默认实现。
 *
 * 传输层从容器注入（`HOST_REQUEST_CLIENT`），功能包不再持模块级请求单例：
 * 应用壳、独立预览、截图夹具各绑一份，页面用 `useService` 取。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
import {
    DriverBindingService,
    IotDriverService,
    PluginConfigService,
    type EntityInput,
    type EntityRecord,
    type DriverPluginArtifactVO,
    type IotDriverCapabilityGroupVO,
    type IotDriverCapabilityVO,
    type IotDriverHealthVO,
    type IotDriverMatchVO,
    type IotDriverRestEndpointVO,
    type IotDriverVO,
    type PluginConfigBatchUploadRespVO,
    type PluginConfigVO,
    type UploadEnvelope
} from './index.ts'

@Single(IotDriverService)
export class HttpIotDriverService extends IotDriverService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    getDriverList() {
        return this.request.get<IotDriverVO[]>({ url: '/iot/driver/list' })
    }

    getCapabilityList() {
        return this.request.get<IotDriverCapabilityVO[]>({ url: '/iot/driver/capability-list' })
    }

    getCapabilityGroupList() {
        return this.request.get<IotDriverCapabilityGroupVO[]>({ url: '/iot/driver/capability-group-list' })
    }

    getRestEndpointList() {
        return this.request.get<IotDriverRestEndpointVO[]>({ url: '/iot/driver/rest-endpoint-list' })
    }

    testDriver(driverKey: string) {
        return this.request.get<IotDriverHealthVO>({ url: '/iot/driver/test', params: { driverKey } })
    }

    matchDriverCapability(protocolKey: string) {
        return this.request.get<IotDriverMatchVO>({ url: '/iot/driver/match', params: { protocolKey } })
    }
}

@Single(PluginConfigService)
export class HttpPluginConfigService extends PluginConfigService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    getPluginConfigPage(params: Record<string, unknown>) {
        return this.request.get<PageResult<PluginConfigVO>>({ url: '/iot/plugin-config/page', params })
    }

    getPluginConfig(id: number) {
        return this.request.get<PluginConfigVO>({ url: '/iot/plugin-config/get', params: { id } })
    }

    createPluginConfig(data: PluginConfigVO) {
        return this.request.post({ url: '/iot/plugin-config/create', data })
    }

    updatePluginConfig(data: PluginConfigVO) {
        return this.request.put({ url: '/iot/plugin-config/update', data })
    }

    deletePluginConfig(id: number) {
        return this.request.delete({ url: '/iot/plugin-config/delete', params: { id } })
    }

    updatePluginStatus(data: Record<string, unknown>) {
        return this.request.put({ url: '/iot/plugin-config/update-status', data })
    }

    reloadPluginConfig() {
        return this.request.post({ url: '/iot/plugin-config/reload' })
    }

    enableUploadedPluginConfig() {
        return this.request.post<number>({ url: '/iot/plugin-config/enable-uploaded' })
    }

    uploadPluginFiles(data: FormData) {
        return this.request.upload<UploadEnvelope<PluginConfigBatchUploadRespVO[]>>({ url: '/iot/plugin-config/upload-files', data })
    }

    getArtifactList() {
        return this.request.get<DriverPluginArtifactVO[]>({ url: '/iot/plugin-config/artifact-list' })
    }
}

@Single(DriverBindingService)
export class HttpDriverBindingService extends DriverBindingService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    getIotDriverBindingPage(params: Record<string, unknown>) {
        return this.request.get<PageResult<EntityRecord>>({ url: '/iot/driver-binding/page', params })
    }

    getIotDriverBinding(id: EntityId) {
        return this.request.get<EntityRecord>({ url: '/iot/driver-binding/get', params: { id } })
    }

    getIotDriverBindingSimpleList(params?: Record<string, unknown>) {
        return this.request.get<EntityRecord[]>({ url: '/iot/driver-binding/simple-list', params })
    }

    listIotDriverBindingByCondition(data?: EntityInput) {
        return this.request.post<EntityRecord[]>({ url: '/iot/driver-binding/list-by-condition', data })
    }
}
