package site.addzero.application.compiler

/** Library 在宿主数据库中拥有的字典和菜单数据边界。 */
data class ApplicationDataScopeDescriptor(
    val dictionaryTypes: Set<String> = emptySet(),
    val dictionaryTypePrefixes: Set<String> = emptySet(),
    val menuPathPrefixes: Set<String> = emptySet(),
)

/** Studio 可选择的基础设施实现。 */
data class InfrastructureProviderDescriptor(
    val capability: String,
    val providerId: String,
    val name: String,
    val description: String,
    val dependency: String,
    val available: Boolean,
    val builtInConfiguration: List<ApplicationConfigurationDescriptor> = emptyList(),
)

/** Studio 中由平台维护结构、由宿主填写默认值的内置配置。 */
data class ApplicationConfigurationDescriptor(
    val path: String,
    val description: String,
    val profile: ApplicationConfigProfile = ApplicationConfigProfile.COMMON,
    val source: ApplicationConfigSource,
    val value: String,
    val defaultValue: String? = null,
    val defaultValueTemplate: String? = null,
    val defaultValueSuggestions: List<String> = emptyList(),
    val sensitive: Boolean = false,
    val secretInput: ApplicationSecretInputDescriptor? = null,
)

/** Studio 中以明文录入、在服务端转换后交给编译器的敏感配置。 */
data class ApplicationSecretInputDescriptor(
    val label: String,
    val transform: ApplicationSecretTransform,
    val required: Boolean = true,
    val minimumLength: Int = 4,
    val maximumBytes: Int = 72,
)

/** 敏感配置进入编译器前必须执行的单向转换。 */
enum class ApplicationSecretTransform {
    BCRYPT,
}

/** 应用编译器使用的结构化能力目录。 */
data class ApplicationCatalog(
    val libraries: List<LsiLibraryDefinition> = emptyList(),
    val infrastructureProviders: List<InfrastructureProviderDescriptor>,
    val builtInConfiguration: List<ApplicationConfigurationDescriptor> = emptyList(),
)

fun ApplicationCatalog.resolveBuiltInConfiguration(
    infrastructure: List<LsiInfrastructureSelection>,
): List<ApplicationConfigurationDescriptor> {
    val selectedProviders = infrastructure.mapTo(mutableSetOf()) { selection ->
        "${selection.capability}:${selection.providerId}"
    }
    return (builtInConfiguration + infrastructureProviders
        .filter { provider -> "${provider.capability}:${provider.providerId}" in selectedProviders }
        .flatMap(InfrastructureProviderDescriptor::builtInConfiguration))
        .distinctBy { descriptor -> "${descriptor.profile}:${descriptor.path}" }
        .sortedWith(compareBy(ApplicationConfigurationDescriptor::profile, ApplicationConfigurationDescriptor::path))
}

fun ApplicationCatalog.resolveDataScope(
    modules: List<LsiApplicationModule>,
): ApplicationDataScopeDescriptor {
    val librariesByCode = libraries.associateBy(LsiLibraryDefinition::code)
    val scopes = modules.mapNotNull { module -> librariesByCode[module.id]?.spec?.dataScope }
    return ApplicationDataScopeDescriptor(
        dictionaryTypes = scopes.flatMapTo(sortedSetOf(), ApplicationDataScopeDescriptor::dictionaryTypes),
        dictionaryTypePrefixes = scopes.flatMapTo(
            sortedSetOf(),
            ApplicationDataScopeDescriptor::dictionaryTypePrefixes,
        ),
        menuPathPrefixes = scopes.flatMapTo(sortedSetOf(), ApplicationDataScopeDescriptor::menuPathPrefixes),
    )
}

fun ApplicationCatalog.validateBuiltInConfiguration(
    definition: LsiApplicationDefinition,
): List<String> {
    val expectedDescriptors = resolveBuiltInConfiguration(definition.infrastructure)
    val expectedKeys = expectedDescriptors.mapTo(mutableSetOf(), ApplicationConfigurationDescriptor::key)
    val reservedKeys = (builtInConfiguration + infrastructureProviders.flatMap(InfrastructureProviderDescriptor::builtInConfiguration))
        .mapTo(mutableSetOf(), ApplicationConfigurationDescriptor::key)
    val entriesByKey = definition.configuration.associateBy(LsiApplicationConfigEntry::key)
    return buildList {
        expectedDescriptors.forEach { descriptor ->
            val entry = entriesByKey[descriptor.key()]
            if (entry == null) {
                add("缺少内置配置: ${descriptor.path}")
            } else if (!descriptor.matchesLockedFields(entry)) {
                add("内置配置元数据与平台目录不一致: ${descriptor.path}")
            }
        }
        definition.configuration
            .filter { entry -> entry.key() in reservedKeys && entry.key() !in expectedKeys }
            .forEach { entry -> add("当前基础设施未启用内置配置: ${entry.path}") }
    }
}

fun ApplicationCatalog.validateInfrastructure(
    definition: LsiApplicationDefinition,
): List<String> = buildList {
    definition.infrastructure.forEach { selection ->
        val provider = infrastructureProviders.singleOrNull { candidate ->
            candidate.capability == selection.capability && candidate.providerId == selection.providerId
        }
        if (provider == null) {
            add("基础设施实现不存在: ${selection.capability}:${selection.providerId}")
        } else {
            if (!provider.available) {
                add("基础设施实现当前不可用: ${selection.capability}:${selection.providerId}")
            }
            if (provider.dependency != selection.dependency) {
                add("基础设施依赖与平台目录不一致: ${selection.capability}:${selection.providerId}")
            }
        }
    }
}

fun ApplicationCatalog.validateIdentityMode(definition: LsiApplicationDefinition): List<String> {
    val librariesByCode = libraries.associateBy(LsiLibraryDefinition::code)
    return definition.modules.mapNotNull { module ->
        val library = librariesByCode[module.id] ?: return@mapNotNull null
        if (definition.identityMode in library.spec.supportedIdentityModes) {
            null
        } else {
            "Library ${module.id} 不支持身份模式 ${definition.identityMode}"
        }
    }
}

private fun ApplicationConfigurationDescriptor.matchesLockedFields(entry: LsiApplicationConfigEntry): Boolean =
    profile == entry.profile &&
        source == entry.source &&
        value == entry.value &&
        sensitive == entry.sensitive

private fun ApplicationConfigurationDescriptor.key() = "$profile:$path"

private fun LsiApplicationConfigEntry.key() = "$profile:$path"

object DefaultApplicationCatalog {
    val value = ApplicationCatalog(
        infrastructureProviders = listOf(
            provider(
                "database",
                "postgresql",
                "PostgreSQL",
                "Jimmer、Flyway 和 PostgreSQL 数据源",
                "//studio/lib/common/database/impl-database-ktor",
                true,
                builtInConfiguration = listOf(
                    environmentConfiguration(
                        "app.database.jdbcUrl",
                        "DB_JDBC_URL",
                        "PostgreSQL JDBC 连接地址",
                        profile = ApplicationConfigProfile.DEVELOPMENT,
                        defaultValueTemplate = "jdbc:postgresql://localhost:5432/{applicationId}",
                    ),
                    environmentConfiguration(
                        "app.database.username",
                        "DB_USERNAME",
                        "数据库登录用户名",
                        profile = ApplicationConfigProfile.DEVELOPMENT,
                    ),
                    environmentConfiguration(
                        "app.database.password",
                        "DB_PASSWORD",
                        "数据库登录密码",
                        profile = ApplicationConfigProfile.DEVELOPMENT,
                    ),
                    environmentConfiguration(
                        "app.database.jdbcUrl",
                        "DB_JDBC_URL",
                        "PostgreSQL JDBC 连接地址",
                        profile = ApplicationConfigProfile.PRODUCTION,
                    ),
                    environmentConfiguration(
                        "app.database.username",
                        "DB_USERNAME",
                        "数据库登录用户名",
                        profile = ApplicationConfigProfile.PRODUCTION,
                    ),
                    environmentConfiguration(
                        "app.database.password",
                        "DB_PASSWORD",
                        "数据库登录密码",
                        profile = ApplicationConfigProfile.PRODUCTION,
                    ),
                    environmentConfiguration(
                        "app.captcha.enabled",
                        "CAPTCHA_ENABLED",
                        "是否启用行为验证码",
                        defaultValue = "false",
                        suggestions = listOf("false", "true"),
                    ),
                    environmentConfiguration(
                        "app.captcha.type",
                        "CAPTCHA_TYPE",
                        "验证码交互类型：blockPuzzle 滑块拼图，clickWord 文字点选",
                        defaultValue = "blockPuzzle",
                        suggestions = listOf("blockPuzzle", "clickWord"),
                    ),
                    environmentConfiguration(
                        "app.captcha.waterMark",
                        "CAPTCHA_WATER_MARK",
                        "验证码图片水印，默认使用应用名称",
                        defaultValueTemplate = "{applicationDisplayName}",
                    ),
                    environmentConfiguration(
                        "app.captcha.aesEnabled",
                        "CAPTCHA_AES_ENABLED",
                        "是否启用验证码请求参数 AES 加密",
                        defaultValue = "true",
                        suggestions = listOf("true", "false"),
                    ),
                    environmentConfiguration(
                        "app.captcha.interferenceOptions",
                        "CAPTCHA_INTERFERENCE_OPTIONS",
                        "验证码干扰图数量，取值 0 到 2",
                        defaultValue = "0",
                        suggestions = listOf("0", "1", "2"),
                    ),
                    environmentConfiguration(
                        "app.captcha.frequencyLimitEnabled",
                        "CAPTCHA_FREQUENCY_LIMIT_ENABLED",
                        "是否限制验证码接口调用频率",
                        defaultValue = "false",
                        suggestions = listOf("false", "true"),
                    ),
                    environmentConfiguration(
                        "app.captcha.getLockLimit",
                        "CAPTCHA_GET_LOCK_LIMIT",
                        "获取验证码失败多少次后临时锁定",
                        defaultValue = "5",
                    ),
                    environmentConfiguration(
                        "app.captcha.getLockSeconds",
                        "CAPTCHA_GET_LOCK_SECONDS",
                        "获取验证码触发锁定后的持续秒数",
                        defaultValue = "10",
                    ),
                    environmentConfiguration(
                        "app.captcha.getMinuteLimit",
                        "CAPTCHA_GET_MINUTE_LIMIT",
                        "每分钟允许获取验证码的次数",
                        defaultValue = "30",
                    ),
                    environmentConfiguration(
                        "app.captcha.checkMinuteLimit",
                        "CAPTCHA_CHECK_MINUTE_LIMIT",
                        "每分钟允许校验验证码的次数",
                        defaultValue = "60",
                    ),
                    environmentConfiguration(
                        "app.captcha.verifyMinuteLimit",
                        "CAPTCHA_VERIFY_MINUTE_LIMIT",
                        "每分钟允许二次验证的次数",
                        defaultValue = "60",
                    ),
                ),
            ),
            provider(
                "object-storage",
                "postgresql",
                "PostgreSQL 对象存储",
                "使用 BYTEA 保存对象内容",
                "//studio/lib/common/object-storage/impl-object-storage-postgresql",
                true,
                builtInConfiguration = listOf(
                    literalConfiguration("app.objectStorage.type", "pg", "对象存储实现类型"),
                ),
            ),
            provider(
                "object-storage",
                "local",
                "本地文件对象存储",
                "使用宿主持久化目录保存对象内容",
                "//studio/lib/common/object-storage/impl-object-storage-local",
                true,
                builtInConfiguration = listOf(
                    literalConfiguration("app.objectStorage.type", "local", "对象存储实现类型"),
                    environmentConfiguration(
                        "app.objectStorage.local.directory",
                        "OBJECT_STORAGE_DIRECTORY",
                        "可写的本地对象存储绝对目录",
                    ),
                ),
            ),
            provider(
                "object-storage",
                "minio",
                "MinIO",
                "兼容 S3 的独立对象存储",
                "//studio/lib/common/object-storage/impl-object-storage-minio",
                true,
                builtInConfiguration = listOf(
                    literalConfiguration("app.objectStorage.type", "minio", "对象存储实现类型"),
                    environmentConfiguration(
                        "app.objectStorage.minio.endpoint",
                        "MINIO_ENDPOINT",
                        "对象存储服务地址",
                        suggestions = listOf("http://localhost:9000"),
                    ),
                    environmentConfiguration(
                        "app.objectStorage.minio.accessKey",
                        "MINIO_ACCESS_KEY",
                        "对象存储访问密钥",
                        sensitive = true,
                    ),
                    environmentConfiguration(
                        "app.objectStorage.minio.secretKey",
                        "MINIO_SECRET_KEY",
                        "对象存储秘密密钥",
                        sensitive = true,
                    ),
                    environmentConfiguration(
                        "app.objectStorage.minio.bucket",
                        "MINIO_BUCKET",
                        "对象存储桶名称，默认根据应用标识生成",
                        defaultValueTemplate = "{applicationIdKebab}",
                    ),
                    environmentConfiguration(
                        "app.objectStorage.minio.createBucket",
                        "MINIO_CREATE_BUCKET",
                        "存储桶不存在时是否自动创建",
                        defaultValue = "true",
                        suggestions = listOf("true", "false"),
                    ),
                ),
            ),
            provider("cache", "postgresql", "PostgreSQL 缓存", "基于 PostgreSQL 的共享键值缓存", "//studio/lib/common/cache/impl-cache-ktor", true),
        ),
        builtInConfiguration = listOf(
            environmentConfiguration(
                "app.security.tokenValidation",
                "TOKEN_VALIDATION",
                "是否校验访问令牌；开发环境默认关闭",
                profile = ApplicationConfigProfile.DEVELOPMENT,
                defaultValue = "false",
                suggestions = listOf("false", "true"),
            ),
            environmentConfiguration(
                "app.security.tokenValidation",
                "TOKEN_VALIDATION",
                "是否校验访问令牌；生产环境默认开启",
                profile = ApplicationConfigProfile.PRODUCTION,
                defaultValue = "true",
                suggestions = listOf("true", "false"),
            ),
            environmentConfiguration(
                "app.security.restPermissionValidation",
                "REST_PERMISSION_VALIDATION",
                "是否校验 REST operation 权限；开发环境默认关闭",
                profile = ApplicationConfigProfile.DEVELOPMENT,
                defaultValue = "false",
                suggestions = listOf("false", "true"),
            ),
            environmentConfiguration(
                "app.security.restPermissionValidation",
                "REST_PERMISSION_VALIDATION",
                "是否校验 REST operation 权限；生产环境默认开启",
                profile = ApplicationConfigProfile.PRODUCTION,
                defaultValue = "true",
                suggestions = listOf("true", "false"),
            ),
            environmentConfiguration(
                "ktor.deployment.port",
                "PORT",
                "HTTP 服务监听端口",
                defaultValue = "48080",
                suggestions = listOf("48080", "8080", "8081"),
            ),
            environmentConfiguration(
                "app.jwt.secret",
                "JWT_SECRET",
                "JWT 签名密钥；开发环境默认使用本地固定值",
                profile = ApplicationConfigProfile.DEVELOPMENT,
                defaultValueTemplate = DEVELOPMENT_JWT_SECRET,
                sensitive = true,
            ),
            environmentConfiguration(
                "app.jwt.secret",
                "JWT_SECRET",
                "JWT 签名密钥；生产环境必须由环境变量提供",
                profile = ApplicationConfigProfile.PRODUCTION,
                sensitive = true,
            ),
            environmentConfiguration(
                "app.admin.passwordHash",
                "ADMIN_PASSWORD_HASH",
                "环境认证的管理员密码 BCrypt 摘要；数据库认证在运行应用的管理员账号区域维护",
                sensitive = true,
                secretInput = ApplicationSecretInputDescriptor(
                    label = "管理员密码",
                    transform = ApplicationSecretTransform.BCRYPT,
                ),
            ),
            environmentConfiguration(
                "app.admin.username",
                "ADMIN_USERNAME",
                "环境认证的管理员用户名；数据库认证在运行应用的管理员账号区域维护",
                defaultValue = "admin",
            ),
            environmentConfiguration(
                "app.publicBaseUrl",
                "PUBLIC_BASE_URL",
                "应用对外公开的基础访问地址",
                defaultValueTemplate = "http://localhost:48080",
                suggestions = listOf("http://localhost:48080", "http://localhost:8080"),
            ),
            environmentConfiguration(
                "app.web.apiPrefix",
                "API_PREFIX",
                "HTTP API 统一路径前缀",
                defaultValue = "/",
                suggestions = listOf("/", "/api", "/admin-api"),
            ),
        ),
    )

    private fun provider(
        capability: String,
        providerId: String,
        name: String,
        description: String,
        dependency: String,
        available: Boolean,
        builtInConfiguration: List<ApplicationConfigurationDescriptor> = emptyList(),
    ) = InfrastructureProviderDescriptor(
        capability,
        providerId,
        name,
        description,
        dependency,
        available,
        builtInConfiguration,
    )

    private fun environmentConfiguration(
        path: String,
        value: String,
        description: String,
        profile: ApplicationConfigProfile = ApplicationConfigProfile.COMMON,
        defaultValue: String? = null,
        defaultValueTemplate: String? = null,
        suggestions: List<String> = emptyList(),
        sensitive: Boolean = false,
        secretInput: ApplicationSecretInputDescriptor? = null,
    ) = ApplicationConfigurationDescriptor(
        path = path,
        description = description,
        profile = profile,
        source = ApplicationConfigSource.ENVIRONMENT,
        value = value,
        defaultValue = defaultValue,
        defaultValueTemplate = defaultValueTemplate,
        defaultValueSuggestions = suggestions,
        sensitive = sensitive,
        secretInput = secretInput,
    )

    private fun literalConfiguration(
        path: String,
        value: String,
        description: String,
    ) = ApplicationConfigurationDescriptor(
        path = path,
        description = description,
        source = ApplicationConfigSource.LITERAL,
        value = value,
    )

}

private const val DEVELOPMENT_JWT_SECRET = "local-jwt-secret-change-before-production"
