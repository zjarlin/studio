package site.addzero.application.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class ApplicationApiEndpointTest {
    @Test
    fun `公开地址和 API 前缀共同组成应用访问地址`() {
        val definition = definition(
            port = "48080",
            publicBaseUrl = "https://example.test/platform/",
            apiPrefix = "/admin-api",
        )

        assertEquals(
            ApplicationApiEndpoint(
                publicBaseUrl = "https://example.test/platform",
                apiPrefix = "/admin-api",
                baseUrl = "https://example.test/platform/admin-api",
            ),
            definition.resolveApiEndpoint(),
        )
    }

    @Test
    fun `未配置公开地址时从应用端口派生本地访问地址`() {
        val definition = definition(port = "48083", publicBaseUrl = null, apiPrefix = "/")

        assertEquals(
            ApplicationApiEndpoint(
                publicBaseUrl = "http://localhost:48083",
                apiPrefix = "/",
                baseUrl = "http://localhost:48083",
            ),
            definition.resolveApiEndpoint(),
        )
    }

    @Test
    fun `拒绝无效端口和无效 API 前缀`() {
        assertNull(definition(port = "70000", publicBaseUrl = null, apiPrefix = "/").resolveApiEndpoint())
        assertNull(definition(port = "48080", publicBaseUrl = null, apiPrefix = "admin-api").resolveApiEndpoint())
        assertNull(definition(port = "48080", publicBaseUrl = "not-a-url", apiPrefix = "/").resolveApiEndpoint())
    }

    @Test
    fun `网关地址包含应用标识并保留应用 API 前缀`() {
        val definition = definition(port = "48083", publicBaseUrl = null, apiPrefix = "/admin-api")

        assertEquals(
            ApplicationApiEndpoint(
                publicBaseUrl = "https://gateway.example.test/base/example-application",
                apiPrefix = "/admin-api",
                baseUrl = "https://gateway.example.test/base/example-application/admin-api",
            ),
            definition.resolveGatewayApiEndpoint("https://gateway.example.test/base/"),
        )
    }

    @Test
    fun `仅元数据归属的目录不暴露应用端点`() {
        val definition = definition(port = "48083", publicBaseUrl = null, apiPrefix = "/admin-api")
            .copy(modules = emptyList())

        assertNull(definition.resolveApiEndpoint())
        assertNull(definition.resolveGatewayApiEndpoint("https://gateway.example.test"))
    }
}

private fun definition(
    port: String,
    publicBaseUrl: String?,
    apiPrefix: String,
): LsiApplicationDefinition = LsiApplicationDefinition(
    applicationId = "example-application",
    displayName = "示例应用",
    modules = listOf(
        LsiApplicationModule(
            id = "example",
            dependency = "//studio/lib/biz/example",
            scanPackage = "site.addzero.example",
        ),
    ),
    configuration = listOfNotNull(
        environmentConfiguration("ktor.deployment.port", "PORT", port),
        publicBaseUrl?.let { value -> environmentConfiguration("app.publicBaseUrl", "PUBLIC_BASE_URL", value) },
        environmentConfiguration("app.web.apiPrefix", "API_PREFIX", apiPrefix),
    ),
)

private fun environmentConfiguration(
    path: String,
    environmentName: String,
    defaultValue: String,
): LsiApplicationConfigEntry = LsiApplicationConfigEntry(
    path = path,
    source = ApplicationConfigSource.ENVIRONMENT,
    value = environmentName,
    defaultValue = defaultValue,
)
