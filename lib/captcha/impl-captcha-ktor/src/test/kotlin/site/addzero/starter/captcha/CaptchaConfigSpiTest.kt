package site.addzero.starter.captcha

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CaptchaConfigSpiTest {
    @Test
    fun `使用中性安全默认值`() {
        val config = ApplicationConfigCaptchaConfigSpi(MapApplicationConfig())

        assertEquals(false, config.enabled)
        assertEquals(CaptchaType.BLOCK_PUZZLE, config.type)
        assertEquals("Application", config.waterMark)
        assertEquals(true, config.aesEnabled)
        assertEquals(0, config.interferenceOptions)
        assertEquals(false, config.frequencyLimitEnabled)
        assertEquals("Application", config.toAnjiProperties().getProperty("captcha.water.mark"))
        assertEquals("0", config.toAnjiProperties().getProperty("captcha.req.frequency.limit.enable"))
    }

    @Test
    fun `中文水印原样映射到 Anji`() {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig("app.captcha.waterMark" to "示例应用"),
        )

        assertEquals("示例应用", config.waterMark)
        assertEquals("示例应用", config.toAnjiProperties().getProperty("captcha.water.mark"))
    }

    @Test
    fun `显式空水印关闭 Anji 水印`() {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig("app.captcha.waterMark" to ""),
        )

        assertEquals("", config.waterMark)
        assertEquals("", config.toAnjiProperties().getProperty("captcha.water.mark"))
    }

    @Test
    fun `映射限流配置为 Anji 属性`() {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig(
                "app.captcha.enabled" to "true",
                "app.captcha.waterMark" to "Demo",
                "app.captcha.frequencyLimitEnabled" to "true",
                "app.captcha.getLockSeconds" to "12",
                "app.captcha.getMinuteLimit" to "31",
                "app.captcha.checkMinuteLimit" to "61",
                "app.captcha.verifyMinuteLimit" to "62",
            ),
        )

        val properties = config.toAnjiProperties()

        assertEquals(true, config.enabled)
        assertEquals("Demo", properties.getProperty("captcha.water.mark"))
        assertEquals("1", properties.getProperty("captcha.req.frequency.limit.enable"))
        assertEquals("12", properties.getProperty("captcha.req.get.lock.seconds"))
        assertEquals("31", properties.getProperty("captcha.req.get.minute.limit"))
        assertEquals("61", properties.getProperty("captcha.req.check.minute.limit"))
        assertEquals("62", properties.getProperty("captcha.req.verify.minute.limit"))
    }

    @Test
    fun `拒绝不支持的验证码类型`() {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig("app.captcha.type" to "unknown"),
        )

        val error = assertThrows(IllegalStateException::class.java) {
            config.type
        }

        assertEquals(
            "配置 app.captcha.type 不支持: unknown，可用值: blockPuzzle, clickWord",
            error.message,
        )
    }
}
