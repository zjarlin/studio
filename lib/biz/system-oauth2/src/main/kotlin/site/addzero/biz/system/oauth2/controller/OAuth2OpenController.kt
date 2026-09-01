package site.addzero.biz.system.oauth2.controller

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.Parameters
import io.ktor.http.auth.HttpAuthHeader
import io.ktor.http.auth.parseAuthorizationHeader
import io.ktor.http.content.NullBody
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.request.contentType
import io.ktor.server.request.receiveParameters
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.system.oauth2.generated.dto.OAuth2AuthorizationRequest
import site.addzero.biz.system.oauth2.generated.dto.OAuth2ClientCredentials
import site.addzero.biz.system.oauth2.generated.dto.OAuth2RequestParameters
import site.addzero.biz.system.oauth2.generated.dto.OAuth2TokenExchangeRequest
import site.addzero.biz.system.oauth2.generated.service.OAuth2AuthorizationService
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.callContext
import io.ktor.server.response.respond
import java.nio.charset.StandardCharsets
import java.util.Base64

/**
 * OAuth2 对外授权控制器。
 */
@Single
class OAuth2OpenController(
    private val service: OAuth2AuthorizationService,
) : Controller {
    override val routeKey: String = "/system/oauth2"

    override fun install(route: Route) {
        route.installOAuth2OpenEndpoints(service)
    }
}

/**
 * 安装 OAuth2 对外授权接口。
 */
fun Route.installOAuth2OpenEndpoints(service: OAuth2AuthorizationService) {
    route("/system/oauth2") {
        allowAnonymous {
            post("/token") {
                val parameters = call.readRequestParameters()
                val request = OAuth2TokenExchangeRequest(
                    grantType = parameters.required("grant_type"),
                    code = parameters["code"],
                    redirectUri = parameters["redirect_uri"],
                    state = parameters["state"],
                    username = parameters["username"],
                    password = parameters["password"],
                    scope = parameters["scope"],
                    refreshToken = parameters["refresh_token"],
                )
                val credentials = call.requireClientCredentials(parameters)
                val response = service.exchangeToken(credentials, request)
                call.respond(response)
            }
            delete("/token") {
                val parameters = call.readRequestParameters()
                val credentials = call.requireClientCredentials(parameters)
                val token = parameters.required("token")
                val response = service.revokeToken(
                    credentials = credentials,
                    token = token,
                )
                call.respond(response)
            }
            post("/check-token") {
                val parameters = call.readRequestParameters()
                val credentials = call.requireClientCredentials(parameters)
                val token = parameters.required("token")
                val response = service.checkToken(
                    credentials = credentials,
                    token = token,
                )
                call.respond(response)
            }
        }
        get("/authorize") {
            val clientId: String by call.queryParameters
            val principal = call.requirePrincipal()
            val response = service.findAuthorizationInfo(principal, clientId)
            call.respond(response)
        }
        post("/authorize") {
            val parameters = call.readRequestParameters()
            val request = OAuth2AuthorizationRequest(
                responseType = parameters.required("response_type"),
                clientId = parameters.required("client_id"),
                scope = parameters["scope"],
                redirectUri = parameters.required("redirect_uri"),
                autoApprove = parameters.requiredBoolean("auto_approve"),
                state = parameters["state"],
            )
            val principal = call.requirePrincipal()
            val redirectUri = service.authorize(principal, request)
            val response = redirectUri ?: NullBody
            call.respond(response)
        }
    }
}

private operator fun OAuth2RequestParameters.get(name: String): String? = query[name] ?: form[name]

private fun OAuth2RequestParameters.required(name: String): String = this[name]?.trim()?.takeIf(String::isNotEmpty)
    ?: throw ValidationException("请求参数 $name 不能为空")

private fun OAuth2RequestParameters.requiredBoolean(name: String): Boolean = when (val value = required(name).lowercase()) {
    "true" -> true
    "false" -> false
    else -> throw ValidationException("请求参数 $name 必须是布尔值")
}

private suspend fun ApplicationCall.readRequestParameters(): OAuth2RequestParameters {
    val form = if (request.contentType().withoutParameters() == ContentType.Application.FormUrlEncoded) {
        receiveParameters()
    } else {
        Parameters.Empty
    }
    return OAuth2RequestParameters(request.queryParameters, form)
}

private fun Parameters.required(name: String): String = this[name]?.trim()?.takeIf(String::isNotEmpty)
    ?: throw ValidationException("请求参数 $name 不能为空")

private fun ApplicationCall.requireClientCredentials(parameters: OAuth2RequestParameters): OAuth2ClientCredentials {
    val header = request.headers[HttpHeaders.Authorization]?.let(::parseAuthorizationHeader)
    if (header is HttpAuthHeader.Single && header.authScheme.equals("Basic", ignoreCase = true)) {
        return decodeBasicCredentials(header.blob)
    }
    return OAuth2ClientCredentials(
        clientId = parameters.required("client_id"),
        clientSecret = parameters.required("client_secret"),
    )
}

private fun decodeBasicCredentials(encoded: String): OAuth2ClientCredentials {
    val decoded = runCatching {
        String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8)
    }.getOrElse {
        throw ValidationException("Basic Authorization 格式错误")
    }
    val separator = decoded.indexOf(':')
    if (separator <= 0 || separator == decoded.lastIndex) {
        throw ValidationException("client_id 或 client_secret 未正确传递")
    }
    return OAuth2ClientCredentials(
        clientId = decoded.substring(0, separator).trim(),
        clientSecret = decoded.substring(separator + 1).trim(),
    ).also { credentials ->
        if (credentials.clientId.isEmpty() || credentials.clientSecret.isEmpty()) {
            throw ValidationException("client_id 或 client_secret 未正确传递")
        }
    }
}

private fun ApplicationCall.requirePrincipal(): LoginPrincipal =
    callContext().principal ?: throw AuthorizationException()
