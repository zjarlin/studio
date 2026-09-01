package site.addzero.starter.security

import io.ktor.server.plugins.origin
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.Controller
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.postMapping

@Named("authSmsController")
@Single
class AuthSmsController(
    private val providers: List<SmsAuthenticationProvider>,
    private val tokenService: JwtTokenService,
    private val authenticationRequestVerification: AuthenticationRequestVerification,
) : Controller {
    override val routeKey: String = "/system/auth"

    override fun Route.installEndpoints() {
        val authSmsService = providers.singleOrNull() ?: return
        allowAnonymous {
            context(authSmsService, tokenService, authenticationRequestVerification) {
                installAuthSmsEndpoints()
            }
        }
    }
}

context(
    authSmsService: SmsAuthenticationProvider,
    tokenService: JwtTokenService,
    authenticationRequestVerification: AuthenticationRequestVerification,
)
fun Route.installAuthSmsEndpoints() {
    postMapping("/sms-login") {
        val command = call.receive<AuthSmsLoginCommand>()
        val identity = authSmsService.login(command.mobile, command.code, call.request.origin.remoteHost)
        val principal = LoginPrincipal(
            userId = identity.userId,
            userType = identity.userType,
            tenantId = identity.tenantId,
            permissions = identity.permissions,
            roles = identity.roles,
        )
        val tokens = tokenService.issue(principal)
        tokens.toLoginResponse(principal.userId)
    }
    postMapping("/send-sms-code") {
        val command = call.receive<AuthSmsSendCommand>()
        authenticationRequestVerification.verify(command.captchaVerification)
        authSmsService.sendCode(
            command.mobile,
            command.scene,
            call.request.origin.remoteHost,
        )
    }
    postMapping("/reset-password") {
        val command = call.receive<AuthResetPasswordCommand>()
        authSmsService.resetPassword(
            command.mobile,
            command.code,
            command.password,
            call.request.origin.remoteHost,
        )
    }
}
