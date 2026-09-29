package site.addzero.starter.studio

import net.mamoe.yamlkt.Yaml
import site.addzero.studio.runtime.STUDIO_HOST_CONFIG_KEYS
import site.addzero.studio.runtime.StudioHostApplication
import site.addzero.studio.runtime.StudioHostApplicationConfig
import site.addzero.studio.runtime.StudioHostApplicationUpdate
import site.addzero.studio.runtime.StudioHostConfigEntry
import site.addzero.studio.runtime.StudioHostEnvironment
import java.nio.file.Files
import java.nio.file.Path

/** 按项目目录约定读写当前宿主的环境配置文件。 */
internal class ApplicationConfigurationFiles private constructor(
    private val resourcesDirectory: Path?,
    private val fallback: StudioHostApplication,
) : StudioHostApplicationConfig {
    override fun read(): StudioHostApplication {
        val directory = resourcesDirectory ?: return fallback
        val common = directory.resolve("config/common.yaml").readConfiguration()
        val environments = Files.list(directory.resolve("config")).use { paths ->
            paths
                .filter(Files::isDirectory)
                .filter { path -> Files.isRegularFile(path.resolve(APPLICATION_CONFIG_FILE)) }
                .map(Path::getFileName)
                .map(Path::toString)
                .sorted(compareByDescending<String> { environment -> environment == fallback.profile }.thenBy { it })
                .map { environment -> environmentView(directory, common, environment) }
                .toList()
        }
        return fallback.copy(environments = environments.ifEmpty { fallback.environments })
    }

    override fun update(command: StudioHostApplicationUpdate): StudioHostApplication {
        require(command.values.keys.none { it.startsWith("app.admin.") }) { "请通过管理员账号入口修改凭据" }
        return write(command)
    }

    fun updateAdministrator(environment: String, username: String, passwordHash: String?): StudioHostApplication = write(
        StudioHostApplicationUpdate(environment, buildMap {
            put("app.admin.username", username)
            passwordHash?.let { put("app.admin.passwordHash", it) }
        }),
    )

    @Synchronized
    private fun write(command: StudioHostApplicationUpdate): StudioHostApplication {
        val directory = requireNotNull(resourcesDirectory) {
            "当前运行方式没有可写的应用配置目录"
        }
        require(ENVIRONMENT_ID.matches(command.environment)) {
            "应用环境无效: ${command.environment}"
        }
        val file = directory.resolve("config/${command.environment}/$APPLICATION_CONFIG_FILE")
        require(Files.isRegularFile(file)) {
            "应用环境不存在: ${command.environment}"
        }
        val knownKeys = STUDIO_HOST_CONFIG_KEYS.associateBy { it.path }
        val configuration = file.readConfiguration()
        command.values.forEach { (path, input) ->
            val key = requireNotNull(knownKeys[path]) {
                "不允许修改配置: $path"
            }
            val value = input.trim()
            validateConfiguration(path, value)
            val existing = configuration.value(path)
                ?: directory.resolve("config/common.yaml").readConfiguration().value(path)
            val environmentVariable = existing.sourceValue().environmentVariable ?: key.environmentVariable
            configuration.set(path, "\$$environmentVariable:$value")
        }
        Files.writeString(file, Yaml.Default.encodeToString(configuration).trimEnd() + "\n")
        return read()
    }

    private fun environmentView(
        directory: Path,
        common: Map<String, Any?>,
        environment: String,
    ): StudioHostEnvironment {
        val environmentConfiguration = directory.resolve("config/$environment/$APPLICATION_CONFIG_FILE").readConfiguration()
        val entries = STUDIO_HOST_CONFIG_KEYS.map { key ->
            val source = (environmentConfiguration.value(key.path) ?: common.value(key.path)).sourceValue()
            StudioHostConfigEntry(
                path = key.path,
                value = source.value.takeUnless { key.sensitive },
                sensitive = key.sensitive,
                environmentVariable = source.environmentVariable ?: key.environmentVariable,
                configured = source.value != null,
            )
        }
        return StudioHostEnvironment(
            id = environment,
            active = environment == fallback.profile,
            editable = true,
            configuration = entries,
        )
    }

    companion object {
        fun locate(
            contributorId: String,
            fallback: StudioHostApplication,
            workingDirectory: Path = Path.of(System.getProperty("user.dir")),
        ): ApplicationConfigurationFiles {
            val resourcesDirectory = listOf(
                workingDirectory.resolve("apps/$contributorId/src/main/resources"),
                workingDirectory.resolve("src/main/resources"),
            ).firstOrNull { candidate -> Files.isDirectory(candidate.resolve("config")) }
            return ApplicationConfigurationFiles(resourcesDirectory, fallback)
        }
    }
}

private data class SourceValue(
    val value: String?,
    val environmentVariable: String? = null,
)

private fun Any?.sourceValue(): SourceValue {
    val raw = this?.toString()?.trim()?.takeIf(String::isNotEmpty) ?: return SourceValue(null)
    if (!raw.startsWith('$')) return SourceValue(raw)
    val reference = raw.removePrefix("$").removeSurrounding("{", "}")
    val separator = reference.indexOf(':')
    if (separator < 0) return SourceValue(value = null, environmentVariable = reference)
    return SourceValue(
        value = reference.substring(separator + 1).takeIf(String::isNotEmpty),
        environmentVariable = reference.substring(0, separator),
    )
}

private fun Path.readConfiguration(): MutableMap<String, Any?> {
    if (!Files.isRegularFile(this)) return linkedMapOf()
    return Yaml.Default.decodeMapFromString(Files.readString(this)).toMutableConfiguration()
}

private fun Map<*, *>.toMutableConfiguration(): MutableMap<String, Any?> = entries.associateTo(linkedMapOf()) { (key, value) ->
    requireNotNull(key).toString() to when (value) {
        is Map<*, *> -> value.toMutableConfiguration()
        is List<*> -> value.map { item -> if (item is Map<*, *>) item.toMutableConfiguration() else item }
        else -> value
    }
}

private fun Map<String, Any?>.value(path: String): Any? = path.split('.').fold(this as Any?) { value, segment ->
    (value as? Map<*, *>)?.get(segment)
}

private fun MutableMap<String, Any?>.set(path: String, value: String) {
    val segments = path.split('.')
    val parent = segments.dropLast(1).fold(this) { current, segment ->
        @Suppress("UNCHECKED_CAST")
        current.getOrPut(segment) { linkedMapOf<String, Any?>() } as MutableMap<String, Any?>
    }
    parent[segments.last()] = value
}

private fun validateConfiguration(path: String, value: String) {
    require(value.isNotEmpty()) { "配置值不能为空: $path" }
    when (path) {
        "ktor.deployment.port" -> require(value.toIntOrNull() in 1..65535) { "服务端口必须在 1 到 65535 之间" }
        "app.publicBaseUrl" -> require(value.startsWith("http://") || value.startsWith("https://")) { "公开地址必须以 http:// 或 https:// 开头" }
        "app.web.apiPrefix" -> require(value.startsWith('/')) { "API 前缀必须以 / 开头" }
        "app.database.jdbcUrl" -> require(value.startsWith("jdbc:")) { "数据库地址必须以 jdbc: 开头" }
    }
}

private const val APPLICATION_CONFIG_FILE = "application.yaml"
private val ENVIRONMENT_ID = Regex("[a-z][a-z0-9-]*")
