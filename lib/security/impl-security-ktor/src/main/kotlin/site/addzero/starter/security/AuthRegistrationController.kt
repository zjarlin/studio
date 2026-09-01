package site.addzero.starter.security

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.Controller
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.allowAnonymous
import io.ktor.server.response.respond

@Named("authRegistrationController")
@Single
class AuthRegistrationController(
    private val registrationProviders: List<RegistrationProvider>,
    private val tokenService: JwtTokenService,
    private val authenticationRequestVerification: AuthenticationRequestVerification,
) : Controller {
    override val routeKey: String = "/system/auth"

    override fun install(route: Route) {
        val registrationService = registrationProviders.singleOrNull() ?: return
        route.allowAnonymous {
            route("/system/auth") {
            post("/register") {
                val command = call.receive<AuthRegisterCommand>()
                authenticationRequestVerification.verify(command.captchaVerification)
                val registered = registrationService.register(
                    RegistrationCommand(
                        username = command.username,
                        nickname = command.nickname,
                        password = command.password,
                        mobile = command.mobile,
                    ),
                )
                val principal = LoginPrincipal(
                    userId = registered.userId,
                    userType = registered.userType,
                    tenantId = registered.tenantId,
                    permissions = emptySet(),
                    roles = emptySet(),
                )
                val tokens = tokenService.issue(principal)
                val response = tokens.toLoginResponse(principal.userId)
                call.respond(response)
            }
            }
        }
    }
}
