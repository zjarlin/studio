package site.addzero.biz.iot.scada

import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal

class ScadaTestContext : CallContextProvider {
    var tenant = 1L
    var permissions = setOf("scada:engineering:access")
    /** 当前调用者的访问令牌；接口资产调用本站接口时透传给宿主网关。 */
    var accessToken: String? = null
    override val current get() = CallContext(
        LoginPrincipal(1, 1, 1, permissions = permissions, roles = emptySet()),
        tenant,
        accessToken = accessToken,
    )
    override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
}
