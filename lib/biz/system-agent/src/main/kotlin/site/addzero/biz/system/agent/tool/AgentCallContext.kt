package site.addzero.biz.system.agent.tool

import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal

/** 在 Agent 工具执行期间绑定调用者身份和租户。 */
suspend fun <T> AgentExecutionContext.withCallContext(
    provider: CallContextProvider,
    block: suspend () -> T,
): T {
    val principal = actor.userId?.let { userId ->
        LoginPrincipal(
            userId = userId,
            userType = requireNotNull(actor.userType) { "认证 Agent 调用缺少用户类型" },
            tenantId = actor.tenantId,
            permissions = actor.permissions,
            roles = actor.roles,
        )
    }
    return provider.withCallContext(
        principal = principal,
        visitTenantId = actor.tenantId,
        block = block,
    )
}
