package site.addzero.biz.system.logger

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single

/**
 * 统一日志插件配置。
 *
 * 全部取值来自宿主 `ApplicationConfig`（`app.systemLog.*`），带安全默认值；
 * 部署时可用 `SYSTEM_LOG_*` 环境变量覆盖，未配置也能直接启动。
 */
@Single
class SystemLogSettings(private val config: ApplicationConfig) {
    /** 总开关：关闭后插件不安装，四张日志表都不再自动写入。 */
    val enabled: Boolean = config.boolean(PATH_ENABLED, true)

    /** API 访问/错误日志独立开关；登录日志与操作日志不受它影响。 */
    val apiLogEnabled: Boolean = config.boolean(PATH_API_LOG_ENABLED, true)

    /** API 日志采样率 0..1，仅作用于 API 日志；审计类的登录/操作日志不采样。 */
    val sampleRate: Double = config.double(PATH_SAMPLE_RATE, 1.0)

    val queueCapacity: Int = config.integer(PATH_QUEUE_CAPACITY, 2048, 1, 65_536)
    val batchSize: Int = config.integer(PATH_BATCH_SIZE, 50, 1, 1_000)
    val flushIntervalMs: Long = config.long(PATH_FLUSH_INTERVAL_MS, 500, 1)
    val shutdownFlushMs: Long = config.long(PATH_SHUTDOWN_FLUSH_MS, 3_000, 0)
    val maxBodyChars: Int = config.integer(PATH_MAX_BODY_CHARS, 8_192, 256, 65_536)
    val maxStackTraceChars: Int = config.integer(PATH_MAX_STACK_TRACE_CHARS, 8_192, 256, 65_536)

    val applicationName: String = config.valueOrNull("app.name") ?: DEFAULT_APPLICATION_NAME

    /**
     * 未登录请求没有 `visitTenantId`，用它兜底，否则写入的行会被分页的租户收窄条件隐藏。
     * 默认取管理员租户（`app.admin.tenantId`）。
     */
    val defaultTenantId: Long? = config.longOrNull("app.admin.tenantId")

    /** 基于去前缀后的业务路径做前缀匹配；内置排除项永远生效，配置只能追加。 */
    val apiLogExcludedPrefixes: List<String> =
        (DEFAULT_API_LOG_EXCLUDED_PREFIXES + config.csv(PATH_API_LOG_EXCLUDED_PATHS)).distinct()

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.integer(path: String, defaultValue: Int, minimum: Int, maximum: Int): Int {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toIntOrNull() ?: throw IllegalStateException("配置 $path 必须是整数")
        check(parsed in minimum..maximum) { "配置 $path 必须介于 $minimum 和 $maximum 之间" }
        return parsed
    }

    private fun ApplicationConfig.long(path: String, defaultValue: Long, minimum: Long): Long {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toLongOrNull() ?: throw IllegalStateException("配置 $path 必须是整数")
        check(parsed >= minimum) { "配置 $path 不能小于 $minimum" }
        return parsed
    }

    private fun ApplicationConfig.double(path: String, defaultValue: Double): Double {
        val value = valueOrNull(path) ?: return defaultValue
        val parsed = value.toDoubleOrNull() ?: throw IllegalStateException("配置 $path 必须是数字")
        check(parsed in 0.0..1.0) { "配置 $path 必须介于 0 和 1 之间" }
        return parsed
    }

    private fun ApplicationConfig.longOrNull(path: String): Long? =
        valueOrNull(path)?.toLongOrNull()

    private fun ApplicationConfig.csv(path: String): List<String> =
        valueOrNull(path)?.split(',')?.map(String::trim)?.filter(String::isNotEmpty).orEmpty()

    private companion object {
        const val PATH_ENABLED = "app.systemLog.enabled"
        const val PATH_API_LOG_ENABLED = "app.systemLog.apiLog.enabled"
        const val PATH_SAMPLE_RATE = "app.systemLog.sampleRate"
        const val PATH_QUEUE_CAPACITY = "app.systemLog.queueCapacity"
        const val PATH_BATCH_SIZE = "app.systemLog.batchSize"
        const val PATH_FLUSH_INTERVAL_MS = "app.systemLog.flushIntervalMs"
        const val PATH_SHUTDOWN_FLUSH_MS = "app.systemLog.shutdownFlushMs"
        const val PATH_MAX_BODY_CHARS = "app.systemLog.maxBodyChars"
        const val PATH_MAX_STACK_TRACE_CHARS = "app.systemLog.maxStackTraceChars"
        const val PATH_API_LOG_EXCLUDED_PATHS = "app.systemLog.apiLogExcludedPaths"
        const val DEFAULT_APPLICATION_NAME = "water-treatment"

        /**
         * 内置排除项。日志页自身必须排除，否则每次刷新都会写入新日志（越看越多）；
         * 其余为平台内部端点与文档、健康检查。路径均已去掉 `/admin-api` 之类的前缀。
         */
        val DEFAULT_API_LOG_EXCLUDED_PREFIXES = listOf(
            "/infra/api-access-log",
            "/infra/api-error-log",
            "/system/login-log",
            "/system/operate-log",
            "/studio",
            "/openapi",
            "/actuator",
            "/v3/api-docs",
            "/swagger",
        )
    }
}
