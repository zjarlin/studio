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
    RuntimeDriverService,
    type EntityInput,
    type EntityRecord,
    type IotDriverCapabilityGroupVO,
    type IotDriverCapabilityVO,
    type IotDriverHealthVO,
    type IotDriverMatchVO,
    type IotDriverRestEndpointVO,
    type IotDriverVO,
    type RuntimeDriverTemplateVO,
    type RuntimeDriverValidationVO,
    type RuntimeDriverVO,
    type RuntimeDriverWriteBody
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


/**
 * 运行期驱动作者面的 HTTP 实现。
 *
 * 端点前缀 `/iot/driver/runtime` 与既有目录端点分开：目录是只读的“平台有哪些协议”，
 * 这一组是“某段源码能不能成为驱动”，写操作需要 `iot:driver:manage`。页面据此
 * 分别展示内置行与运行期行，不让编辑器出现在内置行上。
 */
@Single(RuntimeDriverService)
export class HttpRuntimeDriverService extends RuntimeDriverService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    list() {
        return this.request.get<RuntimeDriverVO[]>({ url: '/iot/driver/runtime/list' })
    }

    get(id: string) {
        return this.request.get<RuntimeDriverVO>({ url: '/iot/driver/runtime/get', params: { id } })
    }

    async template() {
        const result = await this.request.get<RuntimeDriverTemplateVO>({
            url: '/iot/driver/runtime/template'
        })
        return result.template
    }

    validate(body: RuntimeDriverWriteBody) {
        return this.request.post<RuntimeDriverValidationVO>({
            url: '/iot/driver/runtime/validate',
            data: body
        })
    }

    create(body: RuntimeDriverWriteBody) {
        return this.request.post<RuntimeDriverVO>({ url: '/iot/driver/runtime', data: body })
    }

    update(id: string, body: RuntimeDriverWriteBody) {
        return this.request.put<RuntimeDriverVO>({
            url: '/iot/driver/runtime',
            params: { id },
            data: body
        })
    }

    enable(id: string) {
        return this.request.post<RuntimeDriverVO>({
            url: '/iot/driver/runtime/enable',
            params: { id }
        })
    }

    disable(id: string) {
        return this.request.post<RuntimeDriverVO>({
            url: '/iot/driver/runtime/disable',
            params: { id }
        })
    }

    async remove(id: string) {
        await this.request.delete({ url: '/iot/driver/runtime', params: { id } })
    }
}
