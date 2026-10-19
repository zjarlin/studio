package site.addzero.biz.iot.assembly

import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.auth.AuthenticationChecked

internal class ProjectAssetScopeConfig {
    lateinit var validate: (ApplicationCall) -> Unit
}

/** 在宿主完成身份认证后校验当前业务项目，覆盖资产 CRUD 和装配入口。 */
internal val ProjectAssetScope = createRouteScopedPlugin("ProjectAssetScope", ::ProjectAssetScopeConfig) {
    val validate = pluginConfig.validate
    on(AuthenticationChecked) { call -> validate(call) }
}
