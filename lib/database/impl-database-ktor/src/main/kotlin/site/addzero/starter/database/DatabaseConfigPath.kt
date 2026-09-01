package site.addzero.starter.database

import io.ktor.server.config.ApplicationConfig

/** 宿主选择数据库配置路径时使用的配置项。 */
const val DATABASE_CONFIG_PATH_PROPERTY = "app.databaseConfig.path"

/** 普通应用数据库的默认配置路径。 */
const val DEFAULT_DATABASE_CONFIG_PATH = "app.database"

/** 解析宿主选择的数据库配置根路径。 */
fun ApplicationConfig.databaseConfigPath(): String {
    val configured = propertyOrNull(DATABASE_CONFIG_PATH_PROPERTY)
        ?.getString()
        ?.trim()
        ?.removeSuffix(".")
        ?: return DEFAULT_DATABASE_CONFIG_PATH
    require(configured.isNotEmpty()) { "配置 $DATABASE_CONFIG_PATH_PROPERTY 不能为空" }
    return configured
}
