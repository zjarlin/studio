package site.addzero.starter.configcenter

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.install
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.koin.dsl.module
import org.koin.ktor.plugin.Koin
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.starter.installStarters
import site.addzero.starter.web.ApplicationConfigApiRoutingConfigSpi
import site.addzero.starter.web.ApplicationConfigWebConfigSpi
import site.addzero.starter.web.WebStarter

class ConfigCenterStarterTest {
    @Test
    fun `未注册来源时返回空对象而不是报错`() = testApplication {
        installConfigCenter()

        val response = client.get("/admin-api/system/app-config")

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("{}", response.bodyAsText().trim())
    }

    @Test
    fun `公开路由在 API 前缀下返回来源提供的完整配置`() = testApplication {
        installConfigCenter(provider = { mapOf("title" to "示例应用", "showTagsView" to false) })

        val response = client.get("/admin-api/system/app-config")
        val body = response.bodyAsText()

        assertEquals(HttpStatusCode.OK, response.status)
        assertFalse(body.contains("\"code\""), "响应体保持裸对象，不套统一成功包络")
        assertTrue(body.contains("示例应用"))
        assertTrue(body.contains("\"showTagsView\":false"))
    }

    @Test
    fun `端点路径与缓存秒数可按配置覆盖，且 0 表示不缓存`() = testApplication {
        var calls = 0
        installConfigCenter(
            provider = { calls++; mapOf("title" to "T$calls") },
            settings = mapOf(
                "app.runtimeConfig.path" to "/custom/runtime-config",
                "app.runtimeConfig.cacheSeconds" to "0",
            ),
        )

        assertEquals(HttpStatusCode.OK, client.get("/admin-api/custom/runtime-config").status)
        assertEquals(HttpStatusCode.NotFound, client.get("/admin-api/system/app-config").status)
        client.get("/admin-api/custom/runtime-config")
        assertEquals(2, calls)
    }

    @Test
    fun `缓存窗口内只向来源取一次`() = runBlocking {
        var calls = 0
        val cache = CachedRuntimeConfiguration(
            { calls++; mapOf("n" to calls) },
            RuntimeConfigurationCachePolicy(60),
        )

        cache.current()
        cache.current()
        cache.current()

        assertEquals(1, calls)
    }

    private fun ApplicationTestBuilder.installConfigCenter(
        provider: (suspend () -> Map<String, Any?>)? = null,
        settings: Map<String, String> = emptyMap(),
    ) {
        val config = MapApplicationConfig(
            *buildMap {
                put("app.web.apiPrefix", "/admin-api")
                putAll(settings)
            }.entries.map { (key, value) -> key to value }.toTypedArray(),
        )
        val starter = ConfigCenterStarter(
            ApplicationConfigCenterConfigSpi(config),
            ApplicationConfigApiRoutingConfigSpi(config),
        )
        application {
            if (provider != null) {
                install(Koin) {
                    modules(module { single<RuntimeConfigurationProvider> { RuntimeConfigurationProvider(provider) } })
                }
            }
            installStarters(
                listOf(
                    WebStarter(ApplicationConfigWebConfigSpi(MapApplicationConfig()), RequestCallContextProvider()),
                    starter,
                ),
            )
        }
    }
}
