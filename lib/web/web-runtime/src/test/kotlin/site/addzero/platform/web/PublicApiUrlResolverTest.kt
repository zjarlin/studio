package site.addzero.platform.web

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class PublicApiUrlResolverTest {
    @Test
    fun `本地公开地址会追加 API 前缀和资源路径`() {
        val resolver = resolver("http://localhost:48080", "/admin-api")

        assertEquals(
            "http://localhost:48080/admin-api/infra/file/content/1",
            resolver.resolve("/infra/file/content/1"),
        )
    }

    @Test
    fun `网关路径不会被资源路径覆盖`() {
        val resolver = resolver("https://gateway.example.test/iot-app", "/admin-api")

        assertEquals(
            "https://gateway.example.test/iot-app/admin-api/infra/file/content/2",
            resolver.resolve("/infra/file/content/2"),
        )
    }

    @Test
    fun `各段末尾斜杠会被规范化`() {
        val resolver = resolver("https://gateway.example.test/iot-app/", "/")

        assertEquals(
            "https://gateway.example.test/iot-app/infra/file/content/3",
            resolver.resolve("/infra/file/content/3"),
        )
    }

    @Test
    fun `绝对 HTTP 地址保持不变`() {
        val resolver = resolver("https://gateway.example.test/iot-app", "/admin-api")
        val absoluteUrl = "https://cdn.example.test/news/cover.webp"

        assertEquals(absoluteUrl, resolver.resolve(absoluteUrl))
    }

    @Test
    fun `拒绝空资源地址`() {
        val resolver = resolver("https://gateway.example.test/iot-app", "/admin-api")

        assertThrows(IllegalArgumentException::class.java) {
            resolver.resolve("  ")
        }
    }

    @Test
    fun `拒绝没有根斜杠的资源路径`() {
        val resolver = resolver("https://gateway.example.test", "/admin-api")

        assertThrows(IllegalArgumentException::class.java) {
            resolver.resolve("infra/file/content/4")
        }
    }

    private fun resolver(publicBaseUrl: String, apiPrefix: String): PublicApiUrlResolver =
        ApplicationConfigPublicApiUrlResolver(
            MapApplicationConfig(
                "app.publicBaseUrl" to publicBaseUrl,
                "app.web.apiPrefix" to apiPrefix,
            ),
        )
}
