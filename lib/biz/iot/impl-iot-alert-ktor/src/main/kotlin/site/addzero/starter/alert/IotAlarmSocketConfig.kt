package site.addzero.starter.alert

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single

/**
 * 告警 WebSocket 的连接策略。
 *
 * 配置一律来自宿主 YAML（`app.security.tokenValidation`、`app.admin.tenantId`），
 * 与 REST 鉴权读取同一份开关；这里只读，不写死地址或开关。
 */
interface IotAlarmSocketConfigSpi {
    /** 是否校验访问令牌；关闭时（dev 默认）按宿主的开发身份放行。 */
    val tokenValidationEnabled: Boolean

    /** 开发身份所属租户；为 null 表示不过滤租户。 */
    val developmentTenantId: Long?
}

@Single
class ApplicationConfigIotAlarmSocketConfigSpi(
    private val config: ApplicationConfig,
) : IotAlarmSocketConfigSpi {
    override val tokenValidationEnabled: Boolean
        get() = config.propertyOrNull("app.security.tokenValidation")
            ?.getString()?.trim()?.toBooleanStrictOrNull() ?: true

    override val developmentTenantId: Long?
        get() = config.propertyOrNull("app.admin.tenantId")
            ?.getString()?.trim()?.takeIf(String::isNotEmpty)?.toLongOrNull()
}
