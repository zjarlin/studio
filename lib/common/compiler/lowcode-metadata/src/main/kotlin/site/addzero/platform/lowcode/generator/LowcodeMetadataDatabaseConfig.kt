package site.addzero.platform.lowcode.generator

import com.charleskorn.kaml.Yaml
import com.charleskorn.kaml.YamlMap
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText

/**
 * 低代码编译所需的数据库连接配置。
 */
data class LowcodeMetadataDatabaseConfig(
    val jdbcUrl: String,
    val username: String,
    val password: String,
    val schema: String? = null,
) {
    init {
        require(jdbcUrl.isNotBlank()) { "低代码元数据 JDBC URL 不能为空" }
        require(username.isNotBlank()) { "低代码元数据数据库用户名不能为空" }
        require(schema == null || DATABASE_SCHEMA_PATTERN.matches(schema)) {
            "低代码元数据数据库 Schema 不合法: $schema"
        }
    }

    companion object {
        fun fromEnvironment(environment: Map<String, String>): LowcodeMetadataDatabaseConfig =
            fromConfiguration(environment = environment)

        /** 构建元数据优先使用独立 PG 配置，旧应用配置仅在未配置独立数据源时兼容。 */
        fun fromConfiguration(
            developmentDatabaseConfig: Path? = null,
            environment: Map<String, String> = System.getenv(),
        ): LowcodeMetadataDatabaseConfig {
            val local = developmentDatabaseConfig?.takeIf { path -> path.exists() }?.let { path ->
                Yaml.default.parseToYamlNode(path.readText()) as? YamlMap
                    ?: error("元数据数据源配置必须是 YAML 对象: $path")
            }
            fun localValue(key: String): String? {
                val (section, property) = key.split('.', limit = 2)
                val raw = local?.get<YamlMap>(section)?.getScalar(property)?.content ?: return null
                val reference = Regex("""\$\{([A-Z][A-Z0-9_]*)}""").matchEntire(raw)
                return if (reference == null) raw else environment[reference.groupValues[1]]
            }
            val dedicated = environment.keys.any { name -> name.startsWith("METADATA_DB_") } ||
                local?.get<YamlMap>("metadataDatabase")?.getScalar("url") != null
            val prefix = if (dedicated) "METADATA_DB_" else "DB_"
            val section = if (dedicated) "metadataDatabase" else "database"
            fun value(suffix: String, key: String): String? =
                environment[prefix + suffix] ?: localValue("$section.$key")
            val jdbcUrl = requireNotNull(value("JDBC_URL", "url")) {
                "低代码源码构建需要环境变量 METADATA_DB_JDBC_URL"
            }.trim()
            require(jdbcUrl.startsWith("jdbc:postgresql:")) {
                "构建元数据需要 PostgreSQL；请配置 METADATA_DB_JDBC_URL，桌面 DB_JDBC_URL 仍可使用 SQLite"
            }
            return LowcodeMetadataDatabaseConfig(
                jdbcUrl = jdbcUrl,
                username = requireNotNull(value("USERNAME", "username")) {
                    "低代码源码构建需要环境变量 METADATA_DB_USERNAME"
                }.trim(),
                password = requireNotNull(value("PASSWORD", "password")) {
                    "低代码源码构建需要环境变量 METADATA_DB_PASSWORD"
                },
                schema = environment["METADATA_DB_SCHEMA"]?.trim()?.takeIf(String::isNotEmpty)
                    ?: localValue("$section.schema")?.trim()?.takeIf(String::isNotEmpty)
                    ?: "code_studio",
            )
        }
    }
}

private val DATABASE_SCHEMA_PATTERN = Regex("[A-Za-z_][A-Za-z0-9_]*")
