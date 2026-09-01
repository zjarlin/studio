package site.addzero.biz.system.oauth2


import site.addzero.biz.system.oauth2.generated.entity.*
import site.addzero.biz.system.oauth2.generated.service.OAuth2TokenAdminService
import site.addzero.biz.system.oauth2.controller.OAuth2TokenController
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class OAuth2TokenControllerTest {
    @Test
    fun `keeps OAuth2 token admin routes permissions and query binding`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingOAuth2TokenAdminService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("GET:/system/oauth2-token/**", "DELETE:/system/oauth2-token/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing { apiSecurityBoundary { OAuth2TokenController(service).install(this) } }
        }

        val page = client.get("/system/oauth2-token/page?pageNo=2&pageSize=20") { bearerAuth(token) }
        val delete = client.delete("/system/oauth2-token/delete?accessToken=token-a") { bearerAuth(token) }
        val deleteList = client.delete(
            "/system/oauth2-token/delete-list?accessTokens=token-a&accessTokens=token-b&accessTokens=token-c",
        ) { bearerAuth(token) }
        val invalidPage = client.get("/system/oauth2-token/page?pageNo=1") { bearerAuth(token) }

        assertEquals(HttpStatusCode.OK, page.status)
        assertEquals(0, jacksonObjectMapper().readTree(page.body<String>())["code"].asInt())
        assertEquals(2, service.pageNo)
        assertEquals(20, service.pageSize)
        assertEquals("token-a", service.accessToken)
        assertEquals(listOf("token-a", "token-b", "token-c"), service.accessTokens)
        assertEquals(9L, service.context?.visitTenantId)
        assertEquals(400, jacksonObjectMapper().readTree(invalidPage.body<String>())["code"].asInt())
        assertEquals(HttpStatusCode.OK, delete.status)
        assertEquals(HttpStatusCode.OK, deleteList.status)
    }
}

private class RecordingOAuth2TokenAdminService(
    private val callContextProvider: RequestCallContextProvider,
) : OAuth2TokenAdminService {
    var pageNo: Int? = null
    var pageSize: Int? = null
    var accessToken: String? = null
    var accessTokens: List<String>? = null
    var context: CallContext? = null

    override suspend fun findPage(
        pageNo: Int,
        pageSize: Int,
    ): PageResult<OAuth2AccessToken> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        this.context = callContextProvider.current
        return PageResult(emptyList(), 0)
    }

    override suspend fun revoke(accessToken: String): Boolean {
        this.accessToken = accessToken
        this.context = callContextProvider.current
        return true
    }

    override suspend fun revokeAll(accessTokens: List<String>): Boolean {
        this.accessTokens = accessTokens
        this.context = callContextProvider.current
        return true
    }
}
