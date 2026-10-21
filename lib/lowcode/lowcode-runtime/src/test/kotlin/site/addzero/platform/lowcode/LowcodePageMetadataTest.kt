package site.addzero.platform.lowcode

import io.ktor.client.request.get
import io.ktor.client.request.bearerAuth
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.Controller
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import tools.jackson.module.kotlin.jacksonObjectMapper

class LowcodePageMetadataTest {
    private fun contract(label: String) = LowcodeRestContract(
        modelName = "示例", schemaName = "example_Record", modelCode = "record", path = "/records",
        enabledOperations = setOf("PAGE"),
        properties = listOf(
            LowcodeSchemaProperty("name", "string", required = false, label = label, listVisible = true, formVisible = true),
            LowcodeSchemaProperty("secret", "string", required = false, listVisible = true),
        ),
        excludePaths = listOf("secret"),
        queryFields = listOf(LowcodeQueryField("name", "keyword", "LIKE", "string", label = "关键词")),
    )

    @Test
    fun `展示投影保留查询语义并排除禁止返回的字段`() {
        val metadata = contract("名称").toPageMetadata()
        assertEquals(listOf("name"), metadata.columns.map { it.name })
        assertEquals("名称", metadata.columns.single().label)
        assertEquals("keyword", metadata.queryFields.single().parameterName)
        assertFalse(jacksonObjectMapper().writeValueAsString(metadata).contains("example_Record"))
    }

    @Test
    fun `只读路由读取当前契约并继承资源认证权限`() = testApplication {
        var current = contract("原名称")
        val tokens = JwtTokenService(JwtSettings(secret = "metadata-test-secret-with-at-least-32-characters"))
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokens)
            routing {
                apiSecurityBoundary {
                    ExamplePageController { current }.install(this)
                }
            }
        }
        val mapper = jacksonObjectMapper()
        val token = tokens.issue(LoginPrincipal(1, 1, null, setOf("GET:/records/**"), emptySet())).accessToken
        val deniedToken = tokens.issue(LoginPrincipal(2, 1, null, emptySet(), emptySet())).accessToken
        val anonymous = mapper.readTree(client.get("/records/metadata").bodyAsText())
        assertEquals(401, anonymous["code"].asInt())
        val denied = mapper.readTree(client.get("/records/metadata") { bearerAuth(deniedToken) }.bodyAsText())
        assertEquals(403, denied["code"].asInt())
        val first = mapper.readTree(client.get("/records/metadata") { bearerAuth(token) }.bodyAsText())
        assertEquals("原名称", first["data"]["columns"][0]["label"].asString())
        current = contract("新名称").copy(queryFields = emptyList())
        val second = mapper.readTree(client.get("/records/metadata") { bearerAuth(token) }.bodyAsText())
        assertEquals("新名称", second["data"]["columns"][0]["label"].asString())
        assertEquals(0, second["data"]["queryFields"].size())
    }
}

private class ExamplePageController(
    private val contract: () -> LowcodeRestContract,
) : Controller {
    override val routeKey = "/records"

    override fun install(route: Route) {
        route.route(routeKey) {
            installPageMetadata(contract)
        }
    }
}
