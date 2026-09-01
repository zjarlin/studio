package site.addzero.starter.curllog

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CurlLogConfigSpiTest {
    @Test
    fun `默认配置关闭功能并隐藏鉴权信息`() {
        val config = ApplicationConfigCurlLogConfigSpi(MapApplicationConfig())

        assertFalse(config.enabled)
        assertFalse(config.includeAuthorization)
        assertEquals(1024 * 1024, config.maxBodyBytes)
        assertEquals(emptySet<Int>(), config.ignoredErrorCodes)
        assertFalse(config.weCom.enabled)
    }

    @Test
    fun `宿主配置映射错误码和企微参数`() {
        val config = ApplicationConfigCurlLogConfigSpi(
            MapApplicationConfig(
                "app.curlLog.enabled" to "true",
                "app.curlLog.includeAuthorization" to "true",
                "app.curlLog.maxBodyBytes" to "131072",
                "app.curlLog.ignoredErrorCodes" to "401, 403,404",
                "app.curlLog.ignoredExceptionClassNames" to "example.First, example.Second",
                "app.curlLog.weCom.enabled" to "true",
                "app.curlLog.weCom.webhook" to "https://example.com/webhook",
                "app.curlLog.weCom.title" to "服务异常",
                "app.curlLog.weCom.maxContentBytes" to "2048",
                "app.curlLog.weCom.duplicateIntervalSeconds" to "30",
            ),
        )

        assertEquals(true, config.enabled)
        assertEquals(true, config.includeAuthorization)
        assertEquals(131072, config.maxBodyBytes)
        assertEquals(setOf(401, 403, 404), config.ignoredErrorCodes)
        assertEquals(setOf("example.First", "example.Second"), config.ignoredExceptionClassNames)
        assertEquals("https://example.com/webhook", config.weCom.webhook)
        assertEquals("服务异常", config.weCom.title)
        assertEquals(2048, config.weCom.maxContentBytes)
        assertEquals(30, config.weCom.duplicateIntervalSeconds)
    }

    @Test
    fun `启用企微但缺少 webhook 时配置失败`() {
        val config = ApplicationConfigCurlLogConfigSpi(
            MapApplicationConfig("app.curlLog.weCom.enabled" to "true"),
        )

        val error = assertThrows(IllegalStateException::class.java) {
            config.weCom
        }

        assertEquals("配置 app.curlLog.weCom.webhook 不能为空", error.message)
    }

    @Test
    fun `请求体捕获上限拒绝危险配置`() {
        val config = ApplicationConfigCurlLogConfigSpi(
            MapApplicationConfig("app.curlLog.maxBodyBytes" to "0"),
        )

        assertThrows(IllegalStateException::class.java) {
            config.maxBodyBytes
        }
    }
}
