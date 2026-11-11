package site.addzero.platform.web

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.install
import io.ktor.server.auth.principal
import io.ktor.server.request.header
import io.ktor.server.routing.routing
import io.ktor.util.AttributeKey
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException

data class AuthenticatedPrincipal(
    val login: LoginPrincipal,
    val accessToken: String? = null,
)

/**
 * 为所有请求安装租户上下文请求头校验。
 */
fun Application.configureTenantContextValidation() {
    install(TenantContextValidation)
}

fun Application.configureJwtAuthentication(
    tokenService: JwtTokenService,
    restPermissionValidationEnabled: Boolean = true,
    restPermissionPathPrefix: String = "",
    developmentPrincipal: LoginPrincipal? = null,
) {
    routing {
        install(ApiRequestSecurity) {
            this.tokenService = tokenService
            this.restPermissionValidationEnabled = restPermissionValidationEnabled
            pathPrefix = restPermissionPathPrefix
            this.developmentPrincipal = developmentPrincipal
        }
    }
}

fun ApplicationCall.callContext(): CallContext {
    attributes.getOrNull(CALL_CONTEXT_KEY)?.let { context -> return context }
    val authenticated = principal<AuthenticatedPrincipal>()
    val login = authenticated?.login
    val requestedTenantId = request.header(HEADER_TENANT_ID).toLongOrNull(HEADER_TENANT_ID)
    val visitTenantId = request.header(HEADER_VISIT_TENANT_ID).toLongOrNull(HEADER_VISIT_TENANT_ID)
    val requestedProjectId = request.header(HEADER_PROJECT_ID).toLongOrNull(HEADER_PROJECT_ID)
    if (login != null && requestedTenantId != null && requestedTenantId != login.tenantId) {
        throw AuthorizationException("您无权访问该租户的数据")
    }
    if (login != null && visitTenantId != null && visitTenantId != login.tenantId) {
        val canVisitTenant = TENANT_VISIT_PERMISSION in login.permissions || WILDCARD_PERMISSION in login.permissions
        if (!canVisitTenant) {
            throw AuthorizationException("您无权切换租户")
        }
    }
    return CallContext(
        principal = login,
        visitTenantId = visitTenantId ?: requestedTenantId ?: login?.tenantId,
        visitProjectId = requestedProjectId,
        accessToken = authenticated?.accessToken,
    ).also { context -> attributes.put(CALL_CONTEXT_KEY, context) }
}

private val TenantContextValidation = createApplicationPlugin("TenantContextValidation") {
    onCall { call ->
        call.request.header(HEADER_TENANT_ID).toLongOrNull(HEADER_TENANT_ID)
        call.request.header(HEADER_VISIT_TENANT_ID).toLongOrNull(HEADER_VISIT_TENANT_ID)
    }
}

private fun String?.toLongOrNull(headerName: String): Long? {
    if (this.isNullOrBlank()) {
        return null
    }
    return toLongOrNull() ?: throw ValidationException("请求头 $headerName 必须是整数")
}

private const val HEADER_TENANT_ID = "tenant-id"
private const val HEADER_PROJECT_ID = "project-id"
private const val HEADER_VISIT_TENANT_ID = "visit-tenant-id"
private const val TENANT_VISIT_PERMISSION = "GET:/system/tenant/**"
private const val WILDCARD_PERMISSION = RestPermission.ALL
private val CALL_CONTEXT_KEY = AttributeKey<CallContext>("call-context")
