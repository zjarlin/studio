package site.addzero.application.compiler

import site.addzero.deployment.compiler.DeploymentPipelineCompiler

/** 应用编译生成的文本文件。 */
data class GeneratedApplicationFile(
    val filePath: String,
    val content: String,
)

/** 应用编译结果。 */
data class ApplicationCompilation(
    val applicationId: String,
    val files: List<GeneratedApplicationFile>,
    val teamcityFiles: List<GeneratedApplicationFile> = emptyList(),
) {
    val teamcityDirectoryName: String
        get() = ".teamcity-$applicationId"

    /** 供预览和下载使用的完整发行文件列表。 */
    fun distributionFiles(): List<GeneratedApplicationFile> = files + teamcityFiles.map { file ->
        file.copy(filePath = "$teamcityDirectoryName/${file.filePath}")
    }
}

/** 已在 Studio 服务端完成单向转换的敏感配置值。 */
data class ApplicationResolvedSecrets(
    val values: Map<String, String> = emptyMap(),
)

/** 将应用定义确定性编译为可提交的薄应用源码。 */
object ApplicationCompiler {
    fun validate(
        definition: LsiApplicationDefinition,
        catalog: ApplicationCatalog = DefaultApplicationCatalog.value,
    ): List<String> = buildList {
        if (!isValidApplicationId(definition.applicationId)) {
            add("应用标识只能包含小写字母、数字、连字符和下划线，且必须以字母或数字开头和结尾")
        }
        if (isReservedApplicationGatewaySegment(definition.applicationId)) {
            add("应用标识与平台保留路径冲突: ${definition.applicationId}")
        }
        if (definition.displayName.isBlank()) {
            add("应用名称不能为空")
        }
        if (definition.schemaVersion != CURRENT_APPLICATION_SCHEMA_VERSION) {
            add("不支持的应用定义版本: ${definition.schemaVersion}")
        }
        validateFeatures(definition.features, this)
        addAll(catalog.validateInfrastructure(definition))
        addAll(catalog.validateIdentityMode(definition))
        addAll(DeploymentPipelineCompiler.validatePipeline(definition.pipeline))
        duplicateValues(definition.modules.map(LsiApplicationModule::id)).forEach { id ->
            add("业务模块重复: $id")
        }
        duplicateValues(definition.infrastructure.map(LsiInfrastructureSelection::capability)).forEach { capability ->
            add("基础设施能力只能选择一个实现: $capability")
        }
        duplicateValues(definition.configuration.map { entry -> "${entry.profile}:${entry.path}" }).forEach { key ->
            add("配置项重复: $key")
        }
        definition.configuration.forEach { entry ->
            if (!entry.path.matches(CONFIG_PATH_PATTERN)) {
                add("配置路径不合法: ${entry.path}")
            }
            if (entry.value.isBlank()) {
                add("配置值不能为空: ${entry.path}")
            }
            if (entry.source == ApplicationConfigSource.ENVIRONMENT && !entry.value.matches(ENVIRONMENT_NAME_PATTERN)) {
                add("环境变量名不合法: ${entry.value}")
            }
            if (entry.sensitive && entry.source == ApplicationConfigSource.LITERAL) {
                add("敏感配置不能保存字面量: ${entry.path}")
            }
            if (entry.sensitive && !entry.defaultValue.isNullOrBlank()) {
                add("敏感配置不能保存默认值: ${entry.path}")
            }
        }
    }

    fun compile(
        definition: LsiApplicationDefinition,
        catalog: ApplicationCatalog = DefaultApplicationCatalog.value,
        resolvedSecrets: ApplicationResolvedSecrets = ApplicationResolvedSecrets(),
    ): ApplicationCompilation {
        val errors = validate(definition, catalog) + validateResolvedSecrets(definition, resolvedSecrets)
        require(errors.isEmpty()) { errors.joinToString("；") }

        val packageSegment = definition.applicationId.toPackageSegment()
        val packageName = "site.addzero.application.$packageSegment"
        val configurationDescriptors = catalog.resolveBuiltInConfiguration(definition.infrastructure)
            .associateBy { descriptor -> descriptor.key() }
        val developmentPort = definition.developmentPort(configurationDescriptors)
        val files = buildList {
            add(GeneratedApplicationFile("module.yaml", renderModule(definition, packageName)))
            add(
                GeneratedApplicationFile(
                    "src/main/kotlin/${packageName.replace('.', '/')}/Application.kt",
                    renderApplication(packageName, developmentPort),
                ),
            )
            add(GeneratedApplicationFile("src/main/resources/application.yaml", renderMainConfig()))
            add(
                GeneratedApplicationFile(
                    "src/main/resources/config/common.yaml",
                    renderConfig(
                        definition,
                        ApplicationConfigProfile.COMMON,
                        configurationDescriptors,
                        packageName,
                        resolvedSecrets,
                    ),
                ),
            )
            add(
                GeneratedApplicationFile(
                    "src/main/resources/config/dev/application.yaml",
                    renderConfig(
                        definition,
                        ApplicationConfigProfile.DEVELOPMENT,
                        configurationDescriptors,
                        resolvedSecrets = resolvedSecrets,
                    ),
                ),
            )
            add(
                GeneratedApplicationFile(
                    "src/main/resources/config/prod/application.yaml",
                    renderConfig(
                        definition,
                        ApplicationConfigProfile.PRODUCTION,
                        configurationDescriptors,
                        resolvedSecrets = resolvedSecrets,
                    ),
                ),
            )
            renderApplicationDataScopeMigration(definition, catalog)?.let { migration ->
                add(GeneratedApplicationFile(APPLICATION_DATA_SCOPE_MIGRATION_PATH, migration))
            }
        }
        val teamcityFiles = compileApplicationDeployment(definition, configurationDescriptors, resolvedSecrets)
        return ApplicationCompilation(definition.applicationId, files, teamcityFiles)
    }

    private fun renderModule(definition: LsiApplicationDefinition, packageName: String): String {
        val dependencies = definition.applicationDependencies()
        return buildString {
            appendLine("product: jvm/app")
            appendLine()
            appendLine("apply:")
            appendLine("  - //studio/build-config/http-server.module-template.yaml")
            appendLine("  - //studio/build-config/persistence.module-template.yaml")
            appendLine()
            appendLine("dependencies:")
            dependencies.forEach { dependency -> appendLine("  - $dependency") }
            appendLine()
            appendLine("settings:")
            appendLine("  jvm:")
            appendLine("    mainClass: $packageName.ApplicationKt")
            appendLine("  kotlin:")
            appendLine("    allWarningsAsErrors: false")
            appendLine("    compilerPlugins:")
            appendLine("      - id: io.insert-koin.compiler.plugin")
            appendLine("        dependency: \$libs.koin.compiler.plugin")
            appendLine("        options:")
            appendLine("          compileSafety: \"true\"")
            appendLine("          unsafeDslChecks: \"true\"")
            appendLine("          skipDefaultValues: \"true\"")
            appendLine("          moduleId: \":apps:${definition.applicationId}\"")
        }
    }

    private fun renderApplication(packageName: String, developmentPort: Int): String = buildString {
        appendLine("package $packageName")
        appendLine()
        appendLine("import io.ktor.server.application.Application")
        appendLine("import io.ktor.server.application.install")
        appendLine("import io.ktor.server.config.ConfigLoader")
        appendLine("import io.ktor.server.netty.EngineMain")
        appendLine("import org.koin.core.annotation.ComponentScan")
        appendLine("import org.koin.core.annotation.KoinApplication")
        appendLine("import org.koin.core.annotation.Module")
        appendLine("import org.koin.core.annotation.Property")
        appendLine("import org.koin.core.annotation.Single")
        appendLine("import org.koin.ktor.ext.getKoin")
        appendLine("import org.koin.ktor.plugin.Koin")
        appendLine("import org.koin.logger.slf4jLogger")
        appendLine("import org.koin.plugin.module.dsl.withConfiguration")
        appendLine("import site.addzero.starter.APPLICATION_CONFIG_PROPERTY")
        appendLine("import site.addzero.starter.AppStarter")
        appendLine("import site.addzero.starter.installStarters")
        appendLine("import site.addzero.starter.prepareDevelopmentPort")
        appendLine()
        appendLine("fun main(args: Array<String>) {")
        appendLine("    val profile = System.getenv(\"KTOR_ENV\")?.trim()?.ifEmpty { null } ?: \"dev\"")
        appendLine("    require(profile == \"dev\" || profile == \"prod\") { \"KTOR_ENV 仅支持 dev 或 prod\" }")
        appendLine("    prepareDevelopmentPort(profile, $developmentPort)")
        appendLine("    val configArguments = arrayOf(")
        appendLine("        \"-config=application.yaml\",")
        appendLine("        \"-config=config/common.yaml\",")
        appendLine("        \"-config=config/\$profile/application.yaml\",")
        appendLine("    )")
        appendLine("    EngineMain.main(configArguments + args)")
        appendLine("}")
        appendLine()
        appendLine("fun Application.module() {")
        appendLine("    val config = environment.config")
        appendLine("    install(Koin) {")
        appendLine("        slf4jLogger()")
        appendLine("        properties(mapOf(APPLICATION_CONFIG_PROPERTY to config))")
        appendLine("        withConfiguration<ApplicationGraph>()")
        appendLine("    }")
        appendLine("    installStarters(getKoin().getAll<AppStarter>())")
        appendLine("}")
        appendLine()
        appendLine("@KoinApplication(modules = [ApplicationHostModule::class])")
        appendLine("class ApplicationGraph")
        appendLine()
        appendLine("@Module")
        appendLine("@ComponentScan(\"site.addzero\")")
        appendLine("class ApplicationHostModule {")
        appendLine("    @Single")
        appendLine("    fun applicationConfig(")
        appendLine("        @Property(APPLICATION_CONFIG_PROPERTY) config: io.ktor.server.config.ApplicationConfig,")
        appendLine("    ): io.ktor.server.config.ApplicationConfig = config")
        appendLine("}")
    }

    private fun LsiApplicationDefinition.developmentPort(
        configurationDescriptors: Map<String, ApplicationConfigurationDescriptor>,
    ): Int {
        val entry = configuration.singleOrNull { candidate ->
            candidate.profile == ApplicationConfigProfile.COMMON && candidate.path == PORT_CONFIG_PATH
        }
        val descriptor = configurationDescriptors["${ApplicationConfigProfile.COMMON}:$PORT_CONFIG_PATH"]
        val value = when (entry?.source) {
            ApplicationConfigSource.LITERAL -> entry.value
            ApplicationConfigSource.ENVIRONMENT -> entry.defaultValue ?: descriptor?.defaultValue
            null -> descriptor?.defaultValue
        }
        return requireNotNull(value?.toIntOrNull()?.takeIf { port -> port in VALID_PORT_RANGE }) {
            "应用开发端口无效: $value"
        }
    }

    private fun renderMainConfig(): String = """
        app:
          profile:
            active: "${'$'}KTOR_ENV:dev"
    """.trimIndent() + "\n"

    private fun renderApplicationDataScopeMigration(
        definition: LsiApplicationDefinition,
        catalog: ApplicationCatalog,
    ): String? {
        val moduleIds = definition.modules.mapTo(hashSetOf(), LsiApplicationModule::id)
        val dataScope = catalog.resolveDataScope(definition.modules)
        val dictionarySql = if ("system-foundation" in moduleIds) {
            renderDictionaryDataScopeSql(dataScope)
        } else {
            null
        }
        val menuSql = if ("system-user" in moduleIds) {
            renderMenuDataScopeSql(dataScope)
        } else {
            null
        }
        val statements = listOfNotNull(dictionarySql, menuSql)
        if (statements.isEmpty()) {
            return null
        }
        val body = statements.joinToString("\n\n")
        return "-- 由应用编译器根据模块目录生成，限制宿主只保留已选择模块的数据。\n\n$body\n"
    }

    private fun renderDictionaryDataScopeSql(scope: ApplicationDataScopeDescriptor): String {
        val dictionaryTypes = scope.dictionaryTypes.toSqlTextArray()
        val dictionaryTypePrefixes = scope.dictionaryTypePrefixes.toSqlTextArray()
        return """
            DELETE FROM "system_dict_data" data
            WHERE NOT (
                data."dict_type" = ANY ($dictionaryTypes)
                OR EXISTS (
                    SELECT 1
                    FROM unnest($dictionaryTypePrefixes) prefix
                    WHERE left(data."dict_type", length(prefix)) = prefix
                )
            );

            DELETE FROM "system_dict_type" type
            WHERE NOT (
                type."type" = ANY ($dictionaryTypes)
                OR EXISTS (
                    SELECT 1
                    FROM unnest($dictionaryTypePrefixes) prefix
                    WHERE left(type."type", length(prefix)) = prefix
                )
            );
        """.trimIndent()
    }

    private fun renderMenuDataScopeSql(scope: ApplicationDataScopeDescriptor): String {
        val menuPathPrefixes = scope.menuPathPrefixes.toSqlTextArray()
        return """
            CREATE TEMPORARY TABLE "application_retained_menu_ids" (
                "id" BIGINT PRIMARY KEY
            ) ON COMMIT DROP;

            INSERT INTO "application_retained_menu_ids" ("id")
            WITH RECURSIVE menu_paths AS (
                SELECT
                    menu."id",
                    menu."parent_id",
                    CASE
                        WHEN NULLIF(btrim(menu."path"), '') IS NULL THEN '/'
                        ELSE '/' || trim(BOTH '/' FROM btrim(menu."path"))
                    END AS full_path
                FROM "system_menu" menu
                WHERE menu."parent_id" IS NULL OR menu."parent_id" = 0

                UNION ALL

                SELECT
                    child."id",
                    child."parent_id",
                    CASE
                        WHEN NULLIF(btrim(child."path"), '') IS NULL THEN parent.full_path
                        ELSE rtrim(parent.full_path, '/') || '/' || trim(BOTH '/' FROM btrim(child."path"))
                    END AS full_path
                FROM "system_menu" child
                INNER JOIN menu_paths parent ON parent."id" = child."parent_id"
            ),
            selected_menus AS (
                SELECT menu."id", menu."parent_id"
                FROM menu_paths menu
                WHERE EXISTS (
                    SELECT 1
                    FROM unnest($menuPathPrefixes) prefix
                    WHERE menu.full_path = prefix OR menu.full_path LIKE prefix || '/%'
                )
            ),
            retained_menus("id", "parent_id") AS (
                SELECT selected."id", selected."parent_id"
                FROM selected_menus selected

                UNION

                SELECT parent."id", parent."parent_id"
                FROM menu_paths parent
                INNER JOIN retained_menus child ON child."parent_id" = parent."id"
            )
            SELECT retained."id"
            FROM retained_menus retained;

            DELETE FROM "role_menu_mapping" mapping
            WHERE mapping."menu_id" NOT IN (SELECT retained."id" FROM "application_retained_menu_ids" retained);

            DELETE FROM "system_menu" menu
            WHERE menu."id" NOT IN (SELECT retained."id" FROM "application_retained_menu_ids" retained);

            UPDATE "system_menu"
            SET "status" = 1
            WHERE "status" = 0;
        """.trimIndent()
    }

    private fun Set<String>.toSqlTextArray(): String =
        sorted().joinToString(prefix = "ARRAY[", postfix = "]::TEXT[]") { value ->
            "'${value.replace("'", "''")}'"
        }

    private fun renderConfig(
        definition: LsiApplicationDefinition,
        profile: ApplicationConfigProfile,
        configurationDescriptors: Map<String, ApplicationConfigurationDescriptor>,
        packageName: String? = null,
        resolvedSecrets: ApplicationResolvedSecrets = ApplicationResolvedSecrets(),
    ): String {
        val entries = definition.configuration
            .filter { entry -> entry.profile == profile }
            .sortedBy(LsiApplicationConfigEntry::path)
        if (entries.isEmpty() && profile != ApplicationConfigProfile.COMMON) {
            return "{}\n"
        }
        val root = linkedMapOf<String, Any>()
        if (profile == ApplicationConfigProfile.COMMON) {
            root.putPath(listOf("ktor", "application", "modules"), listOf("$packageName.ApplicationKt.module"))
            root.putPath(listOf("app", "identity", "mode"), definition.identityMode.name)
        }
        entries.forEach { entry ->
            val descriptor = configurationDescriptors[entry.key()]
            val conventionalDefaultValue = descriptor
                ?.defaultValueTemplate
                ?.resolveDefaultValue(definition)
            val resolvedSecret = resolvedSecrets.values[entry.key()]
            val scalar = YamlScalar(
                value = entry.renderValue(conventionalDefaultValue, resolvedSecret),
                description = descriptor?.description ?: entry.description,
            )
            root.putPath(entry.path.split('.'), scalar)
        }
        return renderYaml(root)
    }

    private fun LsiApplicationConfigEntry.renderValue(
        conventionalDefaultValue: String?,
        resolvedSecret: String?,
    ): String = when (source) {
        ApplicationConfigSource.LITERAL -> value
        ApplicationConfigSource.ENVIRONMENT -> {
            val resolvedDefaultValue = resolvedSecret ?: defaultValue ?: conventionalDefaultValue
            "\$$value${resolvedDefaultValue?.let { default -> ":$default" }.orEmpty()}"
        }
    }

    private fun validateResolvedSecrets(
        definition: LsiApplicationDefinition,
        resolvedSecrets: ApplicationResolvedSecrets,
    ): List<String> {
        val sensitiveEnvironmentKeys = definition.configuration
            .filter { entry -> entry.sensitive && entry.source == ApplicationConfigSource.ENVIRONMENT }
            .mapTo(mutableSetOf()) { entry -> entry.key() }
        return resolvedSecrets.values.keys
            .filterNot(sensitiveEnvironmentKeys::contains)
            .sorted()
            .map { key -> "敏感配置值没有对应的环境变量配置: $key" }
    }

    private fun ApplicationConfigurationDescriptor.key(): String = "$profile:$path"

    private fun LsiApplicationConfigEntry.key(): String = "$profile:$path"

    private fun String.resolveDefaultValue(definition: LsiApplicationDefinition): String =
        replace(APPLICATION_DISPLAY_NAME_PLACEHOLDER, definition.displayName)
            .replace(APPLICATION_ID_KEBAB_PLACEHOLDER, definition.applicationId.replace('_', '-'))
            .replace(APPLICATION_ID_PLACEHOLDER, definition.applicationId)

    private fun MutableMap<String, Any>.putPath(parts: List<String>, value: Any) {
        val head = parts.first()
        if (parts.size == 1) {
            this[head] = value
            return
        }
        @Suppress("UNCHECKED_CAST")
        val child = getOrPut(head) { linkedMapOf<String, Any>() } as MutableMap<String, Any>
        child.putPath(parts.drop(1), value)
    }

    private fun renderYaml(values: Map<String, Any>, level: Int = 0): String = buildString {
        values.forEach { (key, value) ->
            val indentation = "  ".repeat(level)
            if (value is Map<*, *>) {
                appendLine("$indentation$key:")
                @Suppress("UNCHECKED_CAST")
                append(renderYaml(value as Map<String, Any>, level + 1))
            } else if (value is List<*>) {
                appendLine("$indentation$key:")
                value.forEach { item -> appendLine("$indentation  - \"${item.toString().yamlEscaped()}\"") }
            } else if (value is YamlScalar) {
                value.description
                    ?.lineSequence()
                    ?.map(String::trim)
                    ?.filter(String::isNotEmpty)
                    ?.forEach { comment -> appendLine("$indentation# $comment") }
                appendLine("$indentation$key: \"${value.value.yamlEscaped()}\"")
            } else {
                appendLine("$indentation$key: \"${value.toString().yamlEscaped()}\"")
            }
        }
    }

    private fun String.yamlEscaped(): String = replace("\\", "\\\\").replace("\"", "\\\"")

    private fun String.toPackageSegment(): String = replace('-', '_')

    private data class YamlScalar(
        val value: String,
        val description: String?,
    )

    private fun duplicateValues(values: List<String>): Set<String> =
        values.groupingBy { value -> value }.eachCount().filterValues { count -> count > 1 }.keys

    private fun validateFeatures(
        features: List<LsiApplicationFeature>,
        errors: MutableList<String>,
    ) {
        features.groupingBy { feature -> feature.targetModule to feature.packageName }
            .eachCount()
            .filterValues { count -> count > 1 }
            .keys
            .forEach { (_, packageName) ->
                errors += "功能目录位置重复: $packageName"
            }
        features.groupingBy { feature -> feature.targetModule to feature.featureCode }
            .eachCount()
            .filterValues { count -> count > 1 }
            .keys
            .forEach { (_, code) ->
                errors += "同一模块的功能目录标识重复: $code"
            }
        features.forEach { feature ->
            if (!feature.featureCode.matches(FEATURE_CODE_PATTERN)) {
                errors += "功能目录标识必须使用点分隔的小写包路径: ${feature.featureCode}"
            }
            if (feature.name.isBlank()) {
                errors += "功能目录名称不能为空: ${feature.featureCode}"
            }
            if (!feature.packageName.matches(PACKAGE_NAME_PATTERN)) {
                errors += "功能目录包名不合法: ${feature.packageName}"
            }
            if (feature.targetModule.isBlank()) {
                errors += "功能目录目标模块不能为空: ${feature.featureCode}"
            }
            duplicateValues(feature.modelCodes).forEach { code ->
                errors += "功能目录 ${feature.featureCode} 的实体模型重复: $code"
            }
            duplicateValues(feature.contractCodes).forEach { code ->
                errors += "功能目录 ${feature.featureCode} 的契约重复: $code"
            }
        }
    }

    private val FEATURE_CODE_PATTERN =
        Regex("[a-z0-9](?:[a-z0-9_]*[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9_]*[a-z0-9])?)*")
    private val PACKAGE_NAME_PATTERN = Regex("[a-z][a-z0-9_]*(?:[.][a-z][a-z0-9_]*)*")
    private val CONFIG_PATH_PATTERN = Regex("[A-Za-z][A-Za-z0-9]*(?:[.][A-Za-z][A-Za-z0-9]*)+")
    private val ENVIRONMENT_NAME_PATTERN = Regex("[A-Z][A-Z0-9_]*")
    private const val APPLICATION_ID_PLACEHOLDER = "{applicationId}"
    private const val APPLICATION_ID_KEBAB_PLACEHOLDER = "{applicationIdKebab}"
    private const val APPLICATION_DISPLAY_NAME_PLACEHOLDER = "{applicationDisplayName}"
    private const val PORT_CONFIG_PATH = "ktor.deployment.port"
    private const val APPLICATION_DATA_SCOPE_MIGRATION_PATH =
        "src/main/resources/db/migration/V20260818_020000__application_data_scope.sql"
    private val VALID_PORT_RANGE = 1..65535
}

internal fun LsiApplicationDefinition.applicationDependencies(): List<String> =
    (APPLICATION_BASE_DEPENDENCIES +
        modules.map(LsiApplicationModule::dependency) +
        modules.flatMap(LsiApplicationModule::runtimeDependencies) +
        infrastructure.map(LsiInfrastructureSelection::dependency))
        .distinct()
        .sorted()

private val APPLICATION_BASE_DEPENDENCIES = listOf(
    "//studio/lib/common/core/platform-core",
    "//studio/lib/common/dictionary/translation",
    "//studio/lib/common/security/impl-security-ktor",
    "//studio/lib/common/banner/impl-banner-ktor",
    "//studio/lib/common/business-controller/impl-business-controller-ktor",
    "//studio/lib/common/captcha/impl-captcha-ktor",
    "//studio/lib/common/core/impl-application-ktor",
    "//studio/lib/common/logging/impl-logging-ktor",
    "//studio/lib/common/openapi/impl-openapi-ktor",
    "//studio/lib/common/scheduling/impl-scheduling-ktor",
    "//studio/lib/common/web/impl-web-ktor",
)
