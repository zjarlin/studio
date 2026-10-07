package site.addzero.studio.runtime

import site.addzero.security.administration.AdministratorAccountManager

/** 生成器访问的宿主运行时符号。 */
data class GenerationTargetProfile(
    val id: String,
    val symbols: Map<String, String>,
    val capabilities: Set<String> = emptySet(),
) {
    init {
        require(id.isNotBlank()) {
            "生成目标 id 不能为空"
        }
        require(symbols.keys.none(String::isBlank)) {
            "生成目标符号名不能为空"
        }
        require(symbols.keys.all { key ->
            TARGET_SYMBOL_KEY.matches(key) && TARGET_SYMBOL_PREFIXES.any(key::startsWith)
        }) {
            "生成目标符号必须使用稳定语义键: ${symbols.keys.sorted()}"
        }
        require(symbols.values.none(String::isBlank)) {
            "生成目标符号值不能为空"
        }
        require(symbols.values.all(TARGET_SYMBOL_VALUE::matches)) {
            "生成目标符号值必须是 Kotlin 包名、类型或函数限定名: ${symbols.values.sorted()}"
        }
        require(capabilities.all(TARGET_CAPABILITY::matches)) {
            "生成目标 capability 必须是稳定的小写标识: ${capabilities.sorted()}"
        }
    }
}

private val TARGET_SYMBOL_KEY = Regex("[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*")
private val TARGET_SYMBOL_VALUE = Regex("[A-Za-z_][A-Za-z0-9_]*(?:\\.[A-Za-z_][A-Za-z0-9_]*)+")
private val TARGET_CAPABILITY = Regex("[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*")
private val TARGET_SYMBOL_PREFIXES = setOf("runtime.", "extension.")

/** Studio 访问策略所需的框架无关请求信息。 */
data class StudioAccessRequest(
    val method: String,
    val path: String,
    val headers: Map<String, List<String>>,
)

/** 由宿主决定当前请求能否访问 Studio。 */
fun interface StudioAccessPolicy {
    suspend fun isAllowed(request: StudioAccessRequest): Boolean
}

/** 由宿主使用已有授权语义判定目录权限。 */
fun interface StudioPermissionPolicy {
    suspend fun isGranted(request: StudioAccessRequest, permission: String): Boolean
}

/** 当前宿主已加载的应用配置。 */
data class StudioHostApplication(
    val profile: String,
    val identityMode: String,
    val environments: List<StudioHostEnvironment>,
)

/** 当前宿主某个环境的约定配置。 */
data class StudioHostEnvironment(
    val id: String,
    val active: Boolean,
    val editable: Boolean,
    val configuration: List<StudioHostConfigEntry>,
)

/** 当前宿主的单个生效配置项。 */
data class StudioHostConfigEntry(
    val path: String,
    val value: String?,
    val sensitive: Boolean = false,
    val environmentVariable: String,
    val configured: Boolean,
) {
    init {
        require(path.isNotBlank()) {
            "Studio 宿主配置路径不能为空"
        }
        require(!sensitive || value == null) {
            "Studio 宿主敏感配置不能暴露生效值: $path"
        }
    }
}

/** Studio 允许编辑的少量宿主配置约定。 */
data class StudioHostConfigKey(
    val path: String,
    val environmentVariable: String,
    val sensitive: Boolean = false,
)

val STUDIO_HOST_CONFIG_KEYS = listOf(
    StudioHostConfigKey("ktor.deployment.port", "PORT"),
    StudioHostConfigKey("app.publicBaseUrl", "PUBLIC_BASE_URL"),
    StudioHostConfigKey("app.web.apiPrefix", "API_PREFIX"),
    StudioHostConfigKey("app.database.jdbcUrl", "DB_JDBC_URL"),
    StudioHostConfigKey("app.database.username", "DB_USERNAME"),
    StudioHostConfigKey("app.database.password", "DB_PASSWORD", sensitive = true),
    StudioHostConfigKey("app.jwt.secret", "JWT_SECRET", sensitive = true),
    StudioHostConfigKey("app.admin.username", "ADMIN_USERNAME"),
    StudioHostConfigKey("app.admin.passwordHash", "ADMIN_PASSWORD_HASH", sensitive = true),
)

data class StudioHostApplicationUpdate(
    val environment: String,
    val values: Map<String, String>,
)

interface StudioHostApplicationConfig {
    fun read(): StudioHostApplication

    fun update(command: StudioHostApplicationUpdate): StudioHostApplication
}

/** 单应用 Studio 宿主配置。 */
data class StudioConfig(
    val contributorId: String,
    val applicationId: String? = null,
    val apiBaseUrl: String,
    val displayName: String = contributorId,
    val openApiPath: String = "/v3/api-docs",
    val editableContributorId: String = contributorId,
    /**
     * 额外允许编辑的 contributor 集合。管理员显式配置后，宿主可以在同一控制面维护
     * 其他业务模块（例如 `iot`）的元数据；默认只允许编辑宿主自身的 contributor。
     */
    val editableContributorIds: Set<String> = emptySet(),
    val capabilities: Set<String> = emptySet(),
    val hostApplicationConfig: StudioHostApplicationConfig? = null,
    val administratorAccountManager: AdministratorAccountManager? = null,
    val enabled: Boolean = false,
) {
    init {
        require(contributorId.isNotBlank()) {
            "Studio contributorId 不能为空"
        }
        require(applicationId == null || applicationId.isNotBlank()) {
            "Studio applicationId 不能为空"
        }
        require(displayName.isNotBlank()) {
            "Studio displayName 不能为空"
        }
        require(apiBaseUrl.startsWith('/')) {
            "Studio apiBaseUrl 必须以 / 开头"
        }
        require(openApiPath.startsWith('/')) {
            "Studio openApiPath 必须以 / 开头"
        }
        require(editableContributorIds.none(String::isBlank)) {
            "Studio 额外可编辑 contributor 不能为空"
        }
        require(capabilities.none(String::isBlank)) {
            "Studio capability 不能为空"
        }
    }

    /** 判断某个元数据 contributor 是否允许被本宿主编辑。 */
    fun canEdit(targetContributorId: String): Boolean =
        targetContributorId == editableContributorId || targetContributorId in editableContributorIds
}
