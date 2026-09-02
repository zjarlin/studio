package site.addzero.biz.system.oauth2

import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_CLIENT_CREDENTIALS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.GRANT_PASSWORD
import site.addzero.biz.system.oauth2.generated.dto.*
import site.addzero.biz.system.oauth2.generated.service.OAuth2AuthorizationService
import site.addzero.biz.system.oauth2.controller.OAuth2OpenController
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.basicAuth
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.request.forms.FormDataContent
import io.ktor.http.HttpStatusCode
import io.ktor.http.parameters
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class OAuth2OpenControllerTest {
    @Test
    fun `keeps open token routes authentication parameters and wire fields`() = testApplication {
        val service = RecordingOAuth2AuthorizationService()
        val tokenService = testTokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing { apiSecurityBoundary { OAuth2OpenController(service).install(this) } }
        }

        val exchange = client.post(
            "/system/oauth2/token?grant_type=password&username=admin&password=secret&scope=user.read%20user.write",
        ) {
            basicAuth("client-a", "secret-a")
        }
        assertEquals(HttpStatusCode.OK, exchange.status)
        val exchangeBody = jacksonObjectMapper().readTree(exchange.body<String>())
        assertEquals(0, exchangeBody["code"].asInt())
        assertEquals("access-a", exchangeBody["data"]["access_token"].asString())
        assertEquals("refresh-a", exchangeBody["data"]["refresh_token"].asString())
        assertEquals("bearer", exchangeBody["data"]["token_type"].asString())
        assertEquals("120", exchangeBody["data"]["expires_in"].asString())
        assertEquals(OAuth2ClientCredentials("client-a", "secret-a"), service.credentials)
        assertEquals(GRANT_PASSWORD, service.exchangeRequest?.grantType)
        assertEquals("user.read user.write", service.exchangeRequest?.scope)

        val formExchange = client.post("/system/oauth2/token") {
            setBody(
                FormDataContent(
                    parameters {
                        append("client_id", "client-form")
                        append("client_secret", "secret-form")
                        append("grant_type", "client_credentials")
                    },
                ),
            )
        }
        assertEquals(0, jacksonObjectMapper().readTree(formExchange.body<String>())["code"].asInt())
        assertEquals(OAuth2ClientCredentials("client-form", "secret-form"), service.credentials)
        assertEquals(GRANT_CLIENT_CREDENTIALS, service.exchangeRequest?.grantType)

        val checked = client.post("/system/oauth2/check-token?token=access-a") {
            basicAuth("client-a", "secret-a")
        }
        val checkedBody = jacksonObjectMapper().readTree(checked.body<String>())
        assertEquals(0, checkedBody["code"].asInt())
        assertEquals("7", checkedBody["data"]["user_id"].asString())
        assertEquals("9", checkedBody["data"]["tenant_id"].asString())
        assertEquals("client-a", checkedBody["data"]["client_id"].asString())
        assertEquals("access-a", checkedBody["data"]["access_token"].asString())
        assertEquals("access-a", service.checkedToken)

        val revoked = client.delete("/system/oauth2/token?token=access-a") {
            basicAuth("client-a", "secret-a")
        }
        assertEquals(true, jacksonObjectMapper().readTree(revoked.body<String>())["data"].asBoolean())
        assertEquals("access-a", service.revokedToken)

        val invalid = client.post("/system/oauth2/check-token?token=access-a")
        assertEquals(HttpStatusCode.OK, invalid.status)
        assertEquals(400, jacksonObjectMapper().readTree(invalid.body<String>())["code"].asInt())
    }

    @Test
    fun `protects authorization routes with JWT and binds approval form`() = testApplication {
        val service = RecordingOAuth2AuthorizationService()
        val tokenService = testTokenService()
        val principal = LoginPrincipal(
            userId = 7,
            userType = 2,
            tenantId = 9,
            permissions = setOf("GET:/system/oauth2/**", "POST:/system/oauth2/**"),
            roles = emptySet(),
        )
        val jwt = tokenService.issue(principal).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing { apiSecurityBoundary { OAuth2OpenController(service).install(this) } }
        }

        val unauthorized = client.get("/system/oauth2/authorize?clientId=client-a")
        assertEquals(401, jacksonObjectMapper().readTree(unauthorized.body<String>())["code"].asInt())

        val info = client.get("/system/oauth2/authorize?clientId=client-a") { bearerAuth(jwt) }
        val infoBody = jacksonObjectMapper().readTree(info.body<String>())
        assertEquals(0, infoBody["code"].asInt())
        assertEquals("Application A", infoBody["data"]["client"]["name"].asString())
        assertEquals("user.read", infoBody["data"]["scopes"][0]["key"].asString())
        assertEquals(7L, service.principal?.userId)
        assertEquals(9L, service.principal?.tenantId)

        val approval = client.post("/system/oauth2/authorize") {
            bearerAuth(jwt)
            setBody(
                FormDataContent(
                    parameters {
                        append("response_type", "code")
                        append("client_id", "client-a")
                        append("scope", "{\"user.read\":true}")
                        append("redirect_uri", "https://client.example/callback")
                        append("auto_approve", "false")
                        append("state", "state-a")
                    },
                ),
            )
        }
        val approvalBody = jacksonObjectMapper().readTree(approval.body<String>())
        assertEquals(0, approvalBody["code"].asInt())
        assertEquals("https://client.example/callback?code=code-a&state=state-a", approvalBody["data"].asString())
        assertEquals("code", service.authorizationRequest?.responseType)
        assertEquals(false, service.authorizationRequest?.autoApprove)
        assertEquals("{\"user.read\":true}", service.authorizationRequest?.scope)
    }
}

private class RecordingOAuth2AuthorizationService : OAuth2AuthorizationService {
    var credentials: OAuth2ClientCredentials? = null
    var exchangeRequest: OAuth2TokenExchangeRequest? = null
    var checkedToken: String? = null
    var revokedToken: String? = null
    var principal: LoginPrincipal? = null
    var authorizationRequest: OAuth2AuthorizationRequest? = null

    override suspend fun exchangeToken(
        credentials: OAuth2ClientCredentials,
        request: OAuth2TokenExchangeRequest,
    ): OAuth2AccessTokenResponse {
        this.credentials = credentials
        exchangeRequest = request
        return OAuth2AccessTokenResponse("access-a", "refresh-a", "bearer", 120, "user.read user.write")
    }

    override suspend fun revokeToken(credentials: OAuth2ClientCredentials, token: String): Boolean {
        this.credentials = credentials
        revokedToken = token
        return true
    }

    override suspend fun checkToken(
        credentials: OAuth2ClientCredentials,
        token: String,
    ): OAuth2TokenIntrospectionResponse {
        this.credentials = credentials
        checkedToken = token
        return OAuth2TokenIntrospectionResponse(7, 2, 9, "client-a", listOf("user.read"), token, 1234)
    }

    override suspend fun findAuthorizationInfo(
        principal: LoginPrincipal,
        clientId: String,
    ): OAuth2AuthorizationInfo {
        this.principal = principal
        assertEquals("client-a", clientId)
        return OAuth2AuthorizationInfo(
            client = OAuth2AuthorizationClient("Application A", "https://client.example/logo.png"),
            scopes = listOf(OAuth2ScopeApproval("user.read", true)),
        )
    }

    override suspend fun authorize(
        principal: LoginPrincipal,
        request: OAuth2AuthorizationRequest,
    ): String? {
        this.principal = principal
        authorizationRequest = request
        return "https://client.example/callback?code=code-a&state=state-a"
    }
}

private fun testTokenService(): JwtTokenService =
    JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
