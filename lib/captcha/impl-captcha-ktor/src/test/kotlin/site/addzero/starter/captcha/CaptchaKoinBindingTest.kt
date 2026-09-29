package site.addzero.starter.captcha

import io.ktor.server.config.ApplicationConfig
import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.koin.dsl.koinApplication
import org.koin.dsl.module
import org.koin.plugin.module.dsl.modules
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.BusinessException
import site.addzero.starter.security.AuthenticationRequestVerification
import site.addzero.starter.security.AuthenticationRequestVerifier
import site.addzero.starter.security.SecurityStarterKoinModule
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.ApplicationConfigApiRoutingConfigSpi

class CaptchaKoinBindingTest {
    @Test
    fun `真实编译模块将验证码服务注入 Security 校验器集合`() {
        val application = koinApplication {
            modules(CaptchaStarterKoinModule::class, SecurityStarterKoinModule::class)
            modules(module {
                single<ApplicationConfig> { MapApplicationConfig("app.captcha.enabled" to "true") }
                single<KeyValueCacheStore> { InMemoryKeyValueCacheStore() }
                single<ApiRoutingConfigSpi> { ApplicationConfigApiRoutingConfigSpi(get()) }
            })
        }
        try {
            val captcha = application.koin.get<BehaviorCaptchaService>()
            val verifiers = application.koin.getAll<AuthenticationRequestVerifier>()
            assertEquals(1, verifiers.size)
            assertSame(captcha, verifiers.single())

            val verification = application.koin.get<AuthenticationRequestVerification>()
            val error = assertThrows(BusinessException::class.java) { verification.verify(null) }
            assertEquals(1_002_000_004, error.code)
        } finally {
            application.close()
        }
    }
}
