package site.addzero.starter.captcha

import com.anji.captcha.model.vo.CaptchaVO
import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.cache.KeyValueCacheStore
import java.util.concurrent.ConcurrentHashMap

class CacheBackedBehaviorCaptchaServiceTest {
    @Test
    fun `使用依赖内置图片生成滑块验证码`() {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig(
                "app.captcha.enabled" to "true",
                "app.captcha.type" to "blockPuzzle",
            ),
        )
        val service = CacheBackedBehaviorCaptchaService(config, InMemoryKeyValueCacheStore())

        val response = service.get(
            CaptchaVO().apply {
                captchaType = "blockPuzzle"
                clientUid = "captcha-test-client"
            },
        )
        val data = response.repData as CaptchaVO

        assertTrue(response.isSuccess)
        assertFalse(data.originalImageBase64.isNullOrBlank())
        assertFalse(data.jigsawImageBase64.isNullOrBlank())
        assertFalse(data.token.isNullOrBlank())
        assertFalse(data.secretKey.isNullOrBlank())
    }
}

internal class InMemoryKeyValueCacheStore : KeyValueCacheStore {
    private val values = ConcurrentHashMap<String, String>()

    override fun set(namespace: String, key: String, value: String, expiresInSeconds: Long) {
        values[cacheKey(namespace, key)] = value
    }

    override fun get(namespace: String, key: String): String? = values[cacheKey(namespace, key)]

    override fun exists(namespace: String, key: String): Boolean = values.containsKey(cacheKey(namespace, key))

    override fun delete(namespace: String, key: String) {
        values.remove(cacheKey(namespace, key))
    }

    override fun increment(namespace: String, key: String, amount: Long): Long =
        values.compute(cacheKey(namespace, key)) { _, current ->
            ((current?.toLongOrNull() ?: 0) + amount).toString()
        }?.toLong() ?: amount

    override fun expire(namespace: String, key: String, expiresInSeconds: Long) = Unit

    override fun deleteExpired(): Int = 0

    private fun cacheKey(namespace: String, key: String): String = "$namespace:$key"
}
