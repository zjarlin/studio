package site.addzero.biz.iot.assembly

import io.ktor.server.routing.Route

/**
 * 装配路由安装口。
 *
 * 设备和产品 Controller 都要在自身路由下挂装配端点，而装配实现位于 iot-assembly。
 * 让 Controller 依赖这个接口而不是 `IotAssemblyController`，设备/产品模块就不再反向依赖装配模块。
 */
fun interface AssemblyRouteInstaller {
    fun install(parent: Route, kind: AssemblyKind)
}
