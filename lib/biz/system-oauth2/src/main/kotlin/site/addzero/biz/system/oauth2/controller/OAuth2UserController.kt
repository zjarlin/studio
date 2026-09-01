package site.addzero.biz.system.oauth2.controller

import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_BEARER_AUTH_PROVIDER
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_SCOPE_USER_READ
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.OAUTH2_SCOPE_USER_WRITE
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.auth.authenticate
import io.ktor.server.auth.authentication
import io.ktor.server.auth.bearer
import io.ktor.server.auth.principal
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.application
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.biz.system.oauth2.generated.dto.OAuth2BearerPrincipal
import site.addzero.biz.system.oauth2.generated.dto.OAuth2UserUpdateCommand
import site.addzero.biz.system.oauth2.generated.service.OAuth2BearerAuthenticator
import site.addzero.biz.system.oauth2.generated.service.OAuth2UserService
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous
import io.ktor.server.response.respond

/** OAuth2 授权用户控制器。 */
@Single
class OAuth2UserController(
    private val service: OAuth2UserService,
    private val authenticator: OAuth2BearerAuthenticator,
) : Controller {
    override val routeKey: String = "/system/oauth2/user"

    override fun install(route: Route) {
        route.installOAuth2UserEndpoints(service, authenticator)
    }
}

/** 安装 OAuth2 Bearer 用户资料接口。 */
fun Route.installOAuth2UserEndpoints(
    service: OAuth2UserService,
    authenticator: OAuth2BearerAuthenticator,
) {
    application.authentication {
        bearer(OAUTH2_BEARER_AUTH_PROVIDER) {
            authenticate { credential -> authenticator.authenticate(credential.token) }
        }
    }
    allowAnonymous {
        authenticate(OAUTH2_BEARER_AUTH_PROVIDER) {
            route("/system/oauth2/user") {
                get("/get") {
                    val principal = call.requireOAuth2Scope(OAUTH2_SCOPE_USER_READ)
                    val response = service.findUser(principal.login.userId, principal.login.tenantId)
                    call.respond(response)
                }
                put("/update") {
                    val principal = call.requireOAuth2Scope(OAUTH2_SCOPE_USER_WRITE)
                    val request = call.receive<OAuth2UserUpdateCommand>()
                    val response = service.updateUser(principal.login.userId, principal.login.tenantId, request)
                    call.respond(response)
                }
            }
        }
    }
}

private fun ApplicationCall.requireOAuth2Scope(scope: String): OAuth2BearerPrincipal {
    val principal = principal<OAuth2BearerPrincipal>(OAUTH2_BEARER_AUTH_PROVIDER)
        ?: throw AuthorizationException()
    if (scope !in principal.scopes) {
        throw AuthorizationException("缺少授权范围: $scope")
    }
    return principal
}
