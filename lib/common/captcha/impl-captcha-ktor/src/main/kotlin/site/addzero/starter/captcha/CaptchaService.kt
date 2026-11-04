package site.addzero.starter.captcha

import com.anji.captcha.model.common.ResponseModel
import com.anji.captcha.model.vo.CaptchaVO
import com.anji.captcha.service.CaptchaCacheService
import com.anji.captcha.service.CaptchaService
import com.anji.captcha.service.impl.CaptchaServiceFactory
import org.koin.core.annotation.Single
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.BusinessException
import site.addzero.starter.security.AuthenticationRequestVerifier
import java.util.Properties

/** 行为验证码生成与校验能力。 */
interface BehaviorCaptchaService : AuthenticationRequestVerifier {
    fun get(command: CaptchaVO): ResponseModel

    fun check(command: CaptchaVO): ResponseModel
}

/** 使用 Anji JVM core 和平台统一缓存的行为验证码服务。 */
// 显式暴露间接父接口，确保 Security 的校验器集合收集到同一个验证码实例。
@Single(binds = [BehaviorCaptchaService::class, AuthenticationRequestVerifier::class])
class CacheBackedBehaviorCaptchaService(
    config: CaptchaConfigSpi,
    cacheStore: KeyValueCacheStore,
) : BehaviorCaptchaService {
    private val enabled = config.enabled
    private val properties = config.toAnjiProperties()
    private val delegate: CaptchaService by lazy {
        CaptchaServiceFactory.cacheService[CACHE_TYPE] = AnjiKeyValueCaptchaCacheService(cacheStore)
        CaptchaServiceFactory.getInstance(properties)
    }

    override fun get(command: CaptchaVO): ResponseModel = delegate.get(command)

    override fun check(command: CaptchaVO): ResponseModel = delegate.check(command)

    override fun verify(verification: String?) {
        if (!enabled) {
            return
        }
        val response = delegate.verification(
            CaptchaVO().apply { captchaVerification = verification },
        )
        if (!response.isSuccess) {
            throw BusinessException(AUTH_CAPTCHA_INVALID, response.repMsg ?: "验证码校验失败")
        }
    }
}

internal fun CaptchaConfigSpi.toAnjiProperties(): Properties {
    return Properties().apply {
        setProperty("captcha.type", type.value)
        setProperty("captcha.cacheType", CACHE_TYPE)
        setProperty("captcha.water.mark", waterMark)
        setProperty("captcha.aes.status", aesEnabled.toString())
        setProperty("captcha.interference.options", interferenceOptions.toString())
        setProperty("captcha.req.frequency.limit.enable", frequencyLimitEnabled.toAnjiFlag())
        setProperty("captcha.req.get.lock.limit", getLockLimit.toString())
        setProperty("captcha.req.get.lock.seconds", getLockSeconds.toString())
        setProperty("captcha.req.get.minute.limit", getMinuteLimit.toString())
        setProperty("captcha.req.check.minute.limit", checkMinuteLimit.toString())
        setProperty("captcha.req.verify.minute.limit", verifyMinuteLimit.toString())
        jigsawImagePath?.let { path -> setProperty("captcha.captchaOriginalPath.jigsaw", path) }
        clickWordImagePath?.let { path -> setProperty("captcha.captchaOriginalPath.pic-click", path) }
        rotateImagePath?.let { path -> setProperty("captcha.captchaOriginalPath.rotate", path) }
    }
}

private class AnjiKeyValueCaptchaCacheService(
    private val cacheStore: KeyValueCacheStore,
) : CaptchaCacheService {
    override fun set(key: String, value: String, expiresInSeconds: Long) {
        cacheStore.set(CAPTCHA_CACHE_NAMESPACE, key, value, expiresInSeconds)
    }

    override fun exists(key: String): Boolean = cacheStore.exists(CAPTCHA_CACHE_NAMESPACE, key)

    override fun delete(key: String) {
        cacheStore.delete(CAPTCHA_CACHE_NAMESPACE, key)
    }

    override fun get(key: String): String? = cacheStore.get(CAPTCHA_CACHE_NAMESPACE, key)

    override fun increment(key: String, value: Long): Long =
        cacheStore.increment(CAPTCHA_CACHE_NAMESPACE, key, value)

    override fun setExpire(key: String, expiresInSeconds: Long) {
        cacheStore.expire(CAPTCHA_CACHE_NAMESPACE, key, expiresInSeconds)
    }

    override fun type(): String = CACHE_TYPE
}

private fun Boolean.toAnjiFlag(): String = if (this) "1" else "0"

private const val AUTH_CAPTCHA_INVALID = 1_002_000_004
private const val CACHE_TYPE = "platform"
private const val CAPTCHA_CACHE_NAMESPACE = "behavior-captcha"
