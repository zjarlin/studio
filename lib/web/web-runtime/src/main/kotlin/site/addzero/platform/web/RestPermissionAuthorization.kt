package site.addzero.platform.web

import io.ktor.http.HttpMethod
import io.ktor.http.HttpHeaders
import io.ktor.http.auth.HttpAuthHeader
import io.ktor.http.auth.parseAuthorizationHeader
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.auth.AuthenticationChecked
import io.ktor.server.auth.authentication
import io.ktor.server.auth.principal
import io.ktor.server.request.header
import io.ktor.server.request.httpMethod
import io.ktor.server.request.path
import io.ktor.server.routing.HttpMethodRouteSelector
import io.ktor.server.routing.Route
import io.ktor.server.routing.RouteSelector
import io.ktor.server.routing.RouteSelectorEvaluation
import io.ktor.server.routing.RoutingResolveContext
import io.ktor.server.routing.RoutingPipelineCall
import io.ktor.server.routing.path
import io.ktor.server.routing.routingRoot
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.LoginPrincipal

/** REST operation 权限的规范化表示。 */
data class RestPermission(
    val method: String,
    val path: String,
) {
    val value: String
        get() = "$method:$path"

    fun isGrantedBy(grantedPermission: String): Boolean {
        if (grantedPermission == ALL || grantedPermission == value) {
            return true
        }
        val separatorIndex = grantedPermission.indexOf(':')
        if (separatorIndex <= 0) {
            return false
        }
        val grantedMethod = grantedPermission.substring(0, separatorIndex)
        if (grantedMethod != method) {
            return false
        }
        val grantedPath = grantedPermission.substring(separatorIndex + 1)
        if (grantedPath.matchesSingleSegmentPermission(path)) {
            return true
        }
        if (!grantedPath.endsWith(RESOURCE_PATH_SUFFIX)) {
            return false
        }
        val resourcePath = grantedPath.removeSuffix(RESOURCE_PATH_SUFFIX).trimEnd('/')
        return path == resourcePath || path.startsWith("$resourcePath/")
    }

    companion object {
        const val ALL: String = "*:*"
        private const val RESOURCE_PATH_SUFFIX = "/**"

        fun of(
            method: HttpMethod,
            routePath: String,
            pathPrefix: String = "",
        ): RestPermission = of(method.value, routePath, pathPrefix)

        fun of(
            method: String,
            routePath: String,
            pathPrefix: String = "",
        ): RestPermission = RestPermission(
            method = method.uppercase(),
            path = routePath.normalizedRestPermissionPath(pathPrefix),
        )
    }
}

private fun String.matchesSingleSegmentPermission(actualPath: String): Boolean {
    val grantedSegments = trim('/').split('/')
    if (SINGLE_SEGMENT_WILDCARD !in grantedSegments) {
        return false
    }
    val actualSegments = actualPath.trim('/').split('/')
    return grantedSegments.size == actualSegments.size &&
        grantedSegments.zip(actualSegments).all { (granted, actual) ->
            granted == SINGLE_SEGMENT_WILDCARD || granted == actual
        }
}

private const val SINGLE_SEGMENT_WILDCARD = "*"

/** API 请求安全拦截器配置。 */
internal class ApiRequestSecurityConfig {
    lateinit var tokenService: JwtTokenService
    var restPermissionValidationEnabled: Boolean = true
    var pathPrefix: String = ""
    var developmentPrincipal: LoginPrincipal? = null
}

/**
 * 对已匹配的 API 路由统一执行身份认证和 REST operation 授权。
 */
internal val ApiRequestSecurity = createRouteScopedPlugin(
    name = "ApiRequestSecurity",
    createConfiguration = ::ApiRequestSecurityConfig,
) {
    val tokenService = pluginConfig.tokenService
    val restPermissionValidationEnabled = pluginConfig.restPermissionValidationEnabled
    val pathPrefix = pluginConfig.pathPrefix
    val developmentPrincipal = pluginConfig.developmentPrincipal

    on(AuthenticationChecked) { call ->
        val routingCall = call as? RoutingPipelineCall ?: return@on
        if (!routingCall.route.requiresApiAuthentication()) {
            return@on
        }
        val principal = developmentPrincipal
            ?.let(::AuthenticatedPrincipal)
            ?: call.authenticate(tokenService)
        call.authentication.principal(principal)
        if (restPermissionValidationEnabled) {
            val permissionPath = if (routingCall.route.isDynamicApiRoute()) {
                call.request.path()
            } else {
                routingCall.route.path
            }
            call.requireRestPermission(permissionPath, pathPrefix)
        }
    }
}

/** 标记统一安全拦截器负责的 API 路由边界。 */
fun Route.apiSecurityBoundary(build: Route.() -> Unit): Route =
    createChild(ApiSecurityBoundarySelector).apply(build)

/** 标记按实际请求路径校验权限的动态 API 路由。 */
fun Route.dynamicApiRoute(build: Route.() -> Unit): Route =
    createChild(DynamicApiRouteSelector).apply(build)

/** 显式声明无需平台身份认证的公开路由。 */
fun Route.allowAnonymous(build: Route.() -> Unit): Route =
    createChild(AnonymousRouteSelector).apply(build)

/** 返回路由树中每个 REST operation 是否需要平台身份认证。 */
fun Application.apiRouteAuthentication(pathPrefix: String = ""): Map<String, Boolean> =
    routingRoot.descendants()
        .mapNotNull { route ->
            val method = (route.selector as? HttpMethodRouteSelector)?.method ?: return@mapNotNull null
            if (!route.isWithinApiSecurityBoundary()) {
                return@mapNotNull null
            }
            RestPermission.of(method, route.path, pathPrefix).value to route.requiresApiAuthentication()
        }
        .toMap()

private fun Route.requiresApiAuthentication(): Boolean {
    val selectors = generateSequence(this) { route -> route.parent }
        .map(Route::selector)
        .toList()
    return ApiSecurityBoundarySelector in selectors && AnonymousRouteSelector !in selectors
}

private fun Route.isWithinApiSecurityBoundary(): Boolean =
    generateSequence(this) { route -> route.parent }
        .map(Route::selector)
        .any { selector -> selector === ApiSecurityBoundarySelector }

private fun Route.isDynamicApiRoute(): Boolean =
    generateSequence(this) { route -> route.parent }
        .map(Route::selector)
        .any { selector -> selector === DynamicApiRouteSelector }

private fun ApplicationCall.authenticate(tokenService: JwtTokenService): AuthenticatedPrincipal {
    val header = request.header(HttpHeaders.Authorization)
        ?.let(::parseAuthorizationHeader) as? HttpAuthHeader.Single
    val token = header
        ?.takeIf { value -> value.authScheme.equals(BEARER_SCHEME, ignoreCase = true) }
        ?.blob
        ?: throw AuthenticationException(INVALID_TOKEN_MESSAGE)
    val login = runCatching { tokenService.verifyAccessToken(token) }
        .getOrElse { throw AuthenticationException(INVALID_TOKEN_MESSAGE) }
    return AuthenticatedPrincipal(login, token)
}

private fun ApplicationCall.requireRestPermission(routePath: String, pathPrefix: String) {
    val principal = principal<AuthenticatedPrincipal>()?.login ?: throw AuthorizationException()
    val permission = RestPermission.of(request.httpMethod, routePath, pathPrefix)
    if (principal.permissions.any(permission::isGrantedBy)) {
        return
    }
    throw AuthorizationException("缺少权限: ${permission.value}")
}

internal fun String.normalizedRestPermissionPath(pathPrefix: String = ""): String {
    val normalizedPath = trim().ifEmpty { "/" }.let { path ->
        if (path.startsWith('/')) path else "/$path"
    }.trimEnd('/').ifEmpty { "/" }
    val normalizedPrefix = pathPrefix.trim().trimEnd('/').takeIf(String::isNotEmpty) ?: return normalizedPath
    require(normalizedPrefix.startsWith('/')) { "REST permission 路径前缀必须以 / 开头: $pathPrefix" }
    if (normalizedPath == normalizedPrefix) {
        return "/"
    }
    if (normalizedPath.startsWith("$normalizedPrefix/")) {
        return normalizedPath.removePrefix(normalizedPrefix)
    }
    return normalizedPath
}

private object ApiSecurityBoundarySelector : RouteSelector() {
    override suspend fun evaluate(context: RoutingResolveContext, segmentIndex: Int): RouteSelectorEvaluation =
        RouteSelectorEvaluation.Transparent
}

private object AnonymousRouteSelector : RouteSelector() {
    override suspend fun evaluate(context: RoutingResolveContext, segmentIndex: Int): RouteSelectorEvaluation =
        RouteSelectorEvaluation.Transparent
}

private object DynamicApiRouteSelector : RouteSelector() {
    override suspend fun evaluate(context: RoutingResolveContext, segmentIndex: Int): RouteSelectorEvaluation =
        RouteSelectorEvaluation.Transparent
}

private const val BEARER_SCHEME = "Bearer"
private const val INVALID_TOKEN_MESSAGE = "未登录或令牌已失效"
