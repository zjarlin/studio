package site.addzero.starter.captcha

import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.routing
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.starter.AppStarter
import site.addzero.starter.cache.CacheStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.WebStarter
import site.addzero.starter.web.installApiControllers

@Module
@Configuration
@ComponentScan("site.addzero.starter.captcha")
class CaptchaStarterKoinModule

/** 行为验证码配置 SPI。 */
interface CaptchaConfigSpi {
    val enabled: Boolean
    val type: CaptchaType
    val jigsawImagePath: String?
    val clickWordImagePath: String?
    val rotateImagePath: String?
    val waterMark: String
    val aesEnabled: Boolean
    val interferenceOptions: Int
    val frequencyLimitEnabled: Boolean
    val getLockLimit: Long
    val getLockSeconds: Long
    val getMinuteLimit: Long
    val checkMinuteLimit: Long
    val verifyMinuteLimit: Long
}

/** Anji core 实际注册的验证码类型。 */
enum class CaptchaType(val value: String) {
    BLOCK_PUZZLE("blockPuzzle"),
    CLICK_WORD("clickWord"),
    ;

    companion object {
        fun parse(value: String): CaptchaType = entries.singleOrNull { type -> type.value == value }
            ?: throw IllegalStateException(
                "配置 app.captcha.type 不支持: $value，可用值: ${entries.joinToString { type -> type.value }}",
            )
    }
}

/** 从宿主 Ktor 配置映射行为验证码配置。 */
@Single
class ApplicationConfigCaptchaConfigSpi(
    private val config: ApplicationConfig,
) : CaptchaConfigSpi {
    override val enabled: Boolean
        get() = config.boolean("app.captcha.enabled", false)

    override val type: CaptchaType
        get() = CaptchaType.parse(config.valueOrNull("app.captcha.type") ?: DEFAULT_CAPTCHA_TYPE)

    override val jigsawImagePath: String?
        get() = config.valueOrNull("app.captcha.imagePaths.jigsaw")

    override val clickWordImagePath: String?
        get() = config.valueOrNull("app.captcha.imagePaths.clickWord")

    override val rotateImagePath: String?
        get() = config.valueOrNull("app.captcha.imagePaths.rotate")

    // 显式空字符串表示关闭水印，只有缺省配置才使用中性默认文案。
    override val waterMark: String
        get() = config.propertyOrNull("app.captcha.waterMark")?.getString()?.trim() ?: DEFAULT_WATER_MARK

    override val aesEnabled: Boolean
        get() = config.boolean("app.captcha.aesEnabled", true)

    override val interferenceOptions: Int
        get() = config.int("app.captcha.interferenceOptions", 0, 0..2)

    override val frequencyLimitEnabled: Boolean
        get() = config.boolean("app.captcha.frequencyLimitEnabled", false)

    override val getLockLimit: Long
        get() = config.positiveLong("app.captcha.getLockLimit", 5)

    override val getLockSeconds: Long
        get() = config.positiveLong("app.captcha.getLockSeconds", 10)

    override val getMinuteLimit: Long
        get() = config.positiveLong("app.captcha.getMinuteLimit", 30)

    override val checkMinuteLimit: Long
        get() = config.positiveLong("app.captcha.checkMinuteLimit", 60)

    override val verifyMinuteLimit: Long
        get() = config.positiveLong("app.captcha.verifyMinuteLimit", 60)

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.int(path: String, defaultValue: Int, range: IntRange): Int {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toIntOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        require(parsed in range) { "配置 $path 必须在 ${range.first}..${range.last} 之间" }
        return parsed
    }

    private fun ApplicationConfig.positiveLong(path: String, defaultValue: Long): Long {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toLongOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        require(parsed > 0) { "配置 $path 必须大于 0" }
        return parsed
    }
}

/** 始终公布验证码配置，仅在启用时安装生成与校验路由。 */
@Named("captchaStarter")
@Single
class CaptchaStarter(
    private val config: CaptchaConfigSpi,
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 16

    override val dependsOn
        get() = if (config.enabled) {
            setOf(WebStarter::class, CacheStarter::class)
        } else {
            setOf(WebStarter::class)
        }

    override fun install(target: Application) {
        // 提前校验类型，但不为配置查询初始化 Anji 图片和验证码缓存。
        val clientConfiguration = CaptchaClientConfiguration(config.enabled, config.type.value)
        target.routing {
            installApiControllers(apiRoutingConfig.prefix) {
                installCaptchaConfigurationController(clientConfiguration)
                if (clientConfiguration.enabled) {
                    val service = target.getKoin().get<BehaviorCaptchaService>()
                    context(service) {
                        installCaptchaController()
                    }
                }
            }
        }
    }
}

private const val DEFAULT_CAPTCHA_TYPE = "blockPuzzle"
private const val DEFAULT_WATER_MARK = "Application"
