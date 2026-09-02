package site.addzero.biz.system.tenant

import site.addzero.biz.system.tenant.generated.dto.TenantSiteSummary
import site.addzero.biz.system.tenant.generated.controller.TenantController
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class TenantControllerTest {
    @Test
    fun `returns minimal tenant information without authentication`() = testApplication {
        val crudService = TestTenantService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(TEST_TOKEN_SERVICE)
            routing {
                apiSecurityBoundary {
                    TenantController(crudService, ExampleTenantSiteResolver).install(this)
                }
            }
        }

        val response = client.get("/system/tenant/get-by-website?website=example.test")
        val pageResponse = client.get("/system/tenant/page?pageNo=2&pageSize=5") {
            bearerAuth(TEST_TOKEN)
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())
        val pageBody = jacksonObjectMapper().readTree(pageResponse.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, body["code"].asInt())
        assertEquals("7", body["data"]["id"].asString())
        assertEquals("Example", body["data"]["name"].asString())
        assertEquals(2, body["data"].size())
        assertEquals(0, pageBody["code"].asInt())
        assertEquals(2, crudService.pageNo)
        assertEquals(5, crudService.pageSize)
    }

    @Test
    fun `returns successful null data when website is not bound`() = testApplication {
        application {
            configurePlatformWeb()
            configureJwtAuthentication(TEST_TOKEN_SERVICE)
            routing {
                apiSecurityBoundary {
                    TenantController(TestTenantService(), ExampleTenantSiteResolver).install(this)
                }
            }
        }

        val response = client.get("/system/tenant/get-by-website?website=unknown.test")
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, body["code"].asInt())
        assertTrue(body["data"].isNull)
    }

    @Test
    fun `rejects a missing website parameter`() = testApplication {
        application {
            configurePlatformWeb()
            configureJwtAuthentication(TEST_TOKEN_SERVICE)
            routing {
                apiSecurityBoundary {
                    TenantController(TestTenantService(), ExampleTenantSiteResolver).install(this)
                }
            }
        }

        val response = client.get("/system/tenant/get-by-website")
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(400, body["code"].asInt())
        assertEquals("请求参数 website 不能为空", body["msg"].asString())
    }

    @Test
    fun `normalizes website identifiers consistently`() {
        assertEquals("example.test", normalizeTenantWebsite(" Example.Test. "))
        assertEquals("localhost:3000", normalizeTenantWebsite("LOCALHOST:3000"))
        assertThrows(ValidationException::class.java) { normalizeTenantWebsite("https://example.test") }
        assertThrows(ValidationException::class.java) { normalizeTenantWebsite("  ") }
    }
}

private object ExampleTenantSiteResolver : TenantSiteResolver {
    override suspend fun resolve(website: String): TenantSiteSummary? =
        if (website == "example.test") {
            TenantSiteSummary(id = 7, name = "Example")
        } else {
            null
        }
}

private val TEST_TOKEN_SERVICE = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
private val TEST_TOKEN = TEST_TOKEN_SERVICE.issue(
    LoginPrincipal(
        userId = 7,
        userType = 1,
        tenantId = null,
        permissions = setOf("GET:/system/tenant/**"),
        roles = emptySet(),
    ),
).accessToken
