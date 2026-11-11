package site.addzero.platform.core

/**
 * JWT 验证后得到的登录主体。
 */
data class LoginPrincipal(
    val userId: Long,
    val userType: Int,
    val tenantId: Long?,
    val permissions: Set<String>,
    val roles: Set<String>,
)

/**
 * 单次调用使用的安全和租户上下文。
 */
data class CallContext(
    val principal: LoginPrincipal?,
    /**
     * 本次调用访问的租户。
     *
     * 默认与登录主体所属租户一致，只有获得授权的跨租户代访问才可不同。
     */
    val visitTenantId: Long? = principal?.tenantId,
    /**
     * 本次调用访问的业务项目。
     *
     * 由宿主从受信任的 `project-id` 请求头解析；为空表示未指定项目，此时不做项目级收窄。
     * 该值只用于收窄数据范围，不构成成员授权；成员校验仍由项目聚合入口负责。
     */
    val visitProjectId: Long? = null,
    /**
     * 本次调用携带的访问令牌（仅服务端内部使用）。
     *
     * 用于把调用者身份透传给同一应用的内部请求，例如组态接口资产读取本站的管理接口；
     * 不会被写进响应、日志或资产定义。
     */
    val accessToken: String? = null,
) {
    val userId: Long?
        get() = principal?.userId
}

/** 提供当前协程调用的安全和租户上下文。 */
interface CallContextProvider {
    val current: CallContext

    suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long? = principal?.tenantId,
        block: suspend () -> T,
    ): T
}
