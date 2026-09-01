package site.addzero.starter.curllog

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import java.net.URI

/** 企微 curl 通知配置。 */
data class WeComCurlLogSettings(
    val enabled: Boolean,
    val webhook: String,
    val title: String,
    val maxContentBytes: Int,
    val duplicateIntervalSeconds: Long,
)

/** curl 日志 starter 配置 SPI。 */
interface CurlLogConfigSpi {
    val enabled: Boolean
    val includeAuthorization: Boolean
    val maxBodyBytes: Int
    val ignoredErrorCodes: Set<Int>
    val ignoredExceptionClassNames: Set<String>
    val weCom: WeComCurlLogSettings
}

/** 从宿主 Ktor 配置映射 curl 日志配置。 */
@Single
class ApplicationConfigCurlLogConfigSpi(
    private val config: ApplicationConfig,
) : CurlLogConfigSpi {
    override val enabled: Boolean
        get() = config.boolean(ENABLED_PATH, false)

    override val includeAuthorization: Boolean
        get() = config.boolean(INCLUDE_AUTHORIZATION_PATH, false)

    override val maxBodyBytes: Int
        get() = config.integer(MAX_BODY_BYTES_PATH, DEFAULT_MAX_BODY_BYTES, 1, MAX_ALLOWED_BODY_BYTES)

    override val ignoredErrorCodes: Set<Int>
        get() = config.integerCsv(IGNORED_ERROR_CODES_PATH)

    override val ignoredExceptionClassNames: Set<String>
        get() = config.csv(IGNORED_EXCEPTION_CLASS_NAMES_PATH)

    override val weCom: WeComCurlLogSettings
        get() {
            val settings = WeComCurlLogSettings(
                enabled = config.boolean(WECOM_ENABLED_PATH, false),
                webhook = config.valueOrNull(WECOM_WEBHOOK_PATH).orEmpty(),
                title = config.valueOrNull(WECOM_TITLE_PATH) ?: DEFAULT_NOTIFICATION_TITLE,
                maxContentBytes = config.integer(
                    WECOM_MAX_CONTENT_BYTES_PATH,
                    DEFAULT_MAX_CONTENT_BYTES,
                    MIN_MAX_CONTENT_BYTES,
                    MAX_MAX_CONTENT_BYTES,
                ),
                duplicateIntervalSeconds = config.long(
                    WECOM_DUPLICATE_INTERVAL_PATH,
                    DEFAULT_DUPLICATE_INTERVAL_SECONDS,
                    0,
                ),
            )
            settings.validate()
            return settings
        }

    private fun WeComCurlLogSettings.validate() {
        if (!enabled) {
            return
        }
        check(webhook.isNotBlank()) {
            "配置 $WECOM_WEBHOOK_PATH 不能为空"
        }
        val uri = runCatching { URI.create(webhook) }
            .getOrElse { cause -> throw IllegalStateException("配置 $WECOM_WEBHOOK_PATH 不是合法 URI", cause) }
        check(uri.scheme == "http" || uri.scheme == "https") {
            "配置 $WECOM_WEBHOOK_PATH 仅支持 http 或 https"
        }
    }

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.integer(
        path: String,
        defaultValue: Int,
        minimum: Int,
        maximum: Int,
    ): Int {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toIntOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        check(parsed in minimum..maximum) {
            "配置 $path 必须介于 $minimum 和 $maximum 之间"
        }
        return parsed
    }

    private fun ApplicationConfig.long(path: String, defaultValue: Long, minimum: Long): Long {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toLongOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        check(parsed >= minimum) {
            "配置 $path 不能小于 $minimum"
        }
        return parsed
    }

    private fun ApplicationConfig.csv(path: String): Set<String> {
        val value = valueOrNull(path) ?: return emptySet()
        return value.split(',')
            .map(String::trim)
            .filter(String::isNotEmpty)
            .toSet()
    }

    private fun ApplicationConfig.integerCsv(path: String): Set<Int> = csv(path).mapTo(linkedSetOf()) { value ->
        value.toIntOrNull()
            ?: throw IllegalStateException("配置 $path 包含非整数值: $value")
    }

    private companion object {
        const val ENABLED_PATH = "app.curlLog.enabled"
        const val INCLUDE_AUTHORIZATION_PATH = "app.curlLog.includeAuthorization"
        const val MAX_BODY_BYTES_PATH = "app.curlLog.maxBodyBytes"
        const val IGNORED_ERROR_CODES_PATH = "app.curlLog.ignoredErrorCodes"
        const val IGNORED_EXCEPTION_CLASS_NAMES_PATH = "app.curlLog.ignoredExceptionClassNames"
        const val WECOM_ENABLED_PATH = "app.curlLog.weCom.enabled"
        const val WECOM_WEBHOOK_PATH = "app.curlLog.weCom.webhook"
        const val WECOM_TITLE_PATH = "app.curlLog.weCom.title"
        const val WECOM_MAX_CONTENT_BYTES_PATH = "app.curlLog.weCom.maxContentBytes"
        const val WECOM_DUPLICATE_INTERVAL_PATH = "app.curlLog.weCom.duplicateIntervalSeconds"
        const val DEFAULT_MAX_BODY_BYTES = 1024 * 1024
        const val MAX_ALLOWED_BODY_BYTES = 16 * 1024 * 1024
        const val DEFAULT_NOTIFICATION_TITLE = "接口异常"
        const val DEFAULT_MAX_CONTENT_BYTES = 3800
        const val MIN_MAX_CONTENT_BYTES = 512
        const val MAX_MAX_CONTENT_BYTES = 4096
        const val DEFAULT_DUPLICATE_INTERVAL_SECONDS = 60L
    }
}
