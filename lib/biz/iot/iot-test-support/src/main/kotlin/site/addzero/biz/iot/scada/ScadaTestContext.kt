package site.addzero.biz.iot.scada

import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal

class ScadaTestContext : CallContextProvider {
    var tenant = 1L
    var permissions = setOf("scada:engineering:access")
    override val current get() = CallContext(LoginPrincipal(1, 1, 1, permissions = permissions, roles = emptySet()), tenant)
    override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
}
