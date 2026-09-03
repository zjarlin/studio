package site.addzero.starter.security

import io.ktor.server.application.call
import io.ktor.server.auth.principal
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.AuthenticatedPrincipal
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.allowAnonymous

context(
    authenticator: UserAuthenticator,
    tokenService: JwtTokenService,
    authenticationRequestVerification: AuthenticationRequestVerification,
)
fun Route.installAuthenticationController(localLoginEnabled: Boolean = true) {
    route("/system/auth") {
        if (localLoginEnabled) {
            allowAnonymous {
                post("/login") {
                    val command = call.receive<AuthLoginCommand>()
                    authenticationRequestVerification.verify(command.captchaVerification)
                    val username = command.username.required("登录账号不能为空")
                    val password = command.password.required("密码不能为空")
                    val principal = authenticator.authenticate(username, password)
                        ?: throw BusinessException(AUTH_LOGIN_BAD_CREDENTIALS, "登录失败，账号密码不正确")
                    val tokens = tokenService.issue(principal)
                    val response = tokens.toLoginResponse(principal.userId)
                    call.respond(response)
                }
                post("/refresh-token") {
                    val refreshToken: String by call.queryParameters
                    val principal = tokenService.verifyRefreshToken(refreshToken)
                    val tokens = tokenService.issue(principal)
                    val response = tokens.toLoginResponse(principal.userId)
                    call.respond(response)
                }
            }
        }
        post("/logout") {
            val accessToken = call.principal<AuthenticatedPrincipal>()?.accessToken
            if (accessToken != null) {
                tokenService.revokeAccessToken(accessToken)
            }
            call.respond(true)
        }
        get("/get-permission-info") {
            val principal = call.principal<AuthenticatedPrincipal>()?.login
                ?: throw AuthenticationException()
            val response = authenticator.permissionInfo(principal.userId) ?: principal.toPermissionInfo()
            call.respond(response)
        }
    }
}

private fun site.addzero.platform.core.LoginPrincipal.toPermissionInfo(): AuthPermissionInfoResp =
    AuthPermissionInfoResp().also { response ->
        response.user = AuthUserInfo(
            id = userId,
            username = userId.toString(),
            nickname = userId.toString(),
            tenantId = tenantId,
        )
        response.roles = roles
        response.permissions = permissions
    }

internal fun site.addzero.platform.web.IssuedTokens.toLoginResponse(userId: Long): AuthLoginResp {
    val response = AuthLoginResp()
    response.userId = userId
    response.accessToken = accessToken
    response.refreshToken = refreshToken
    response.expiresTime = expiresTime
    return response
}

private fun String?.required(message: String): String =
    this?.trim()?.takeIf { value -> value.isNotEmpty() } ?: throw ValidationException(message)

private const val AUTH_LOGIN_BAD_CREDENTIALS = 1_002_000_000
