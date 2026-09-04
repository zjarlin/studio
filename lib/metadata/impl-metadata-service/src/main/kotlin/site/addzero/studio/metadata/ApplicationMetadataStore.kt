package site.addzero.studio.metadata

import site.addzero.application.compiler.ApplicationCompiler
import site.addzero.application.compiler.ApplicationConfigProfile
import site.addzero.application.compiler.ApplicationConfigSource
import site.addzero.application.compiler.ApplicationConfigurationDescriptor
import site.addzero.application.compiler.ApplicationIdentityMode
import site.addzero.application.compiler.DefaultApplicationCatalog
import site.addzero.application.compiler.LibraryKind
import site.addzero.application.compiler.LsiApplicationConfigEntry
import site.addzero.application.compiler.LsiApplicationSpec
import site.addzero.application.compiler.LsiInfrastructureSelection
import site.addzero.application.compiler.LsiLibraryDefinition
import site.addzero.application.compiler.LsiLibraryFeature
import site.addzero.application.compiler.LsiLibrarySpec
import site.addzero.deployment.compiler.LsiDeploymentPipeline
import site.addzero.deployment.compiler.LsiFrontendPipeline
import site.addzero.deployment.compiler.LsiRepositoryContext
import site.addzero.application.compiler.ApplicationCompilation
import site.addzero.application.compiler.ApplicationCatalog
import site.addzero.application.compiler.LsiApplicationDefinition
import site.addzero.application.compiler.resolve
import site.addzero.studio.contract.ApplicationInfrastructureProviderView
import site.addzero.studio.contract.StudioApplicationConfigEntryCommand
import site.addzero.studio.contract.StudioApplicationConfigProfile
import site.addzero.studio.contract.StudioApplicationConfigSource
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import java.nio.file.Path
import java.sql.ResultSet

private val APPLICATION_CODE = Regex("[a-z][a-z0-9-]*")
private val CONFIG_PATH = Regex("[a-zA-Z][a-zA-Z0-9]*(?:\\.[a-zA-Z][a-zA-Z0-9]*)*")
private val ENVIRONMENT_NAME = Regex("[A-Z][A-Z0-9_]*")

internal fun MetadataSession.applicationList(): List<ObjectNode> {
    val sql = """
        SELECT application.id, application.application_code, application.name, application.identity_mode,
               application.library_ids, application.infrastructure, application.configuration,
               application.pipeline, application.frontend_source_directory, application.backend_migration_directory,
               application.status, application.contributor_id
        FROM $schema.studio_application application
        ORDER BY application.application_code
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) add(rows.toApplication(mapper))
            }
        }
    }
}

internal fun applicationInfrastructureCatalog(): List<ApplicationInfrastructureProviderView> =
    DefaultApplicationCatalog.value.infrastructureProviders
        .filter { provider -> provider.available }
        .sortedWith(compareBy({ provider -> provider.capability }, { provider -> provider.providerId }))
        .map { provider ->
            ApplicationInfrastructureProviderView(
                capability = provider.capability,
                providerId = provider.providerId,
                name = provider.name,
                description = provider.description,
                dependency = provider.dependency,
                configuration = provider.builtInConfiguration.map(ApplicationConfigurationDescriptor::toCommand),
            )
        }

internal fun MetadataSession.applicationDetail(id: Long): ObjectNode {
    val sql = """
        SELECT application.id, application.application_code, application.name, application.identity_mode,
               application.library_ids, application.infrastructure, application.configuration,
               application.pipeline, application.frontend_source_directory, application.backend_migration_directory,
               application.status, application.contributor_id
        FROM $schema.studio_application application
        WHERE application.id = ?
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("应用不存在: $id")
            rows.toApplication(mapper)
        }
    }
}

internal fun MetadataSession.validateApplication(command: JsonNode): MetadataValidationResult {
    val errors = mutableListOf<String>()
    val applicationCode = command.optionalText("applicationCode")
    if (applicationCode == null || !APPLICATION_CODE.matches(applicationCode)) errors += "applicationCode 必须使用小写短横线标识"
    if (command.optionalText("name") == null) errors += "应用名称不能为空"
    val identityMode = command.optionalText("identityMode")
    if (identityMode !in setOf("EXTERNAL_JWT", "LOCAL")) errors += "identityMode 不受支持"
    command.optionalText("frontendSourceDirectory")?.let { directory ->
        if (!runCatching { Path.of(directory).isAbsolute }.getOrDefault(false)) {
            errors += "frontendSourceDirectory 必须是绝对路径"
        }
    }
    command.optionalText("backendMigrationDirectory")?.let { directory ->
        if (!runCatching { Path.of(directory).isAbsolute }.getOrDefault(false)) {
            errors += "backendMigrationDirectory 必须是绝对路径"
        }
    }
    val libraryIds = command.arrayOrEmpty("libraryIds", mapper)
    if (libraryIds.any { item -> !item.isIntegralNumber }) errors += "libraryIds 必须是整数数组"
    val infrastructure = command.arrayOrEmpty("infrastructure", mapper)
    infrastructure.forEachIndexed { index, item ->
        if (item.optionalText("capability") == null) errors += "infrastructure[$index].capability 不能为空"
        if (item.optionalText("providerId") == null) errors += "infrastructure[$index].providerId 不能为空"
        if (item.optionalText("dependency") == null) errors += "infrastructure[$index].dependency 不能为空"
    }
    val configuration = command.arrayOrEmpty("configuration", mapper)
    configuration.forEachIndexed { index, item ->
        val path = item.optionalText("path")
        if (path == null || !CONFIG_PATH.matches(path)) errors += "configuration[$index].path 不是合法配置路径"
        val source = item.optionalText("source")
        if (source !in setOf("LITERAL", "ENVIRONMENT")) errors += "configuration[$index].source 不受支持"
        if (source == "ENVIRONMENT") {
            val value = item.optionalText("value")
            if (value == null || !ENVIRONMENT_NAME.matches(value)) errors += "环境变量配置必须使用大写下划线名称"
        }
        if (item.booleanOrDefault("sensitive", false) && source == "LITERAL") errors += "敏感配置不能以内置明文保存"
    }
    val id = command.optionalLong("id")
    if (id != null) requireEditableApplication(id)
    if (applicationCode != null && hasOtherApplication(id, applicationCode)) errors += "applicationCode 已存在: $applicationCode"
    if (errors.isEmpty()) {
        runCatching {
            applicationCompilationInput(command).let { (definition, catalog) ->
                errors += ApplicationCompiler.validate(definition, catalog)
            }
        }.onFailure { error ->
            errors += error.message ?: "应用定义无法解析"
        }
    }
    return MetadataValidationResult(errors.isEmpty(), errors.distinct())
}

internal fun MetadataSession.saveApplication(command: JsonNode): ObjectNode {
    val validation = validateApplication(command)
    if (!validation.valid) badRequest(validation.errors.joinToString("；"))
    val id = command.optionalLong("id")
    val savedId = if (id == null) insertApplication(command) else {
        updateApplication(id, command)
        id
    }
    return applicationDetail(savedId)
}

internal fun MetadataSession.deleteApplications(ids: List<Long>): Boolean {
    ids.forEach { id ->
        requireEditableApplication(id)
        if (!deleteById("studio_application", id)) notFound("应用不存在: $id")
    }
    return true
}

internal fun MetadataSession.compileApplication(id: Long): ApplicationCompilation {
    val application = applicationDetail(id)
    val (definition, catalog) = applicationCompilationInput(application)
    return ApplicationCompiler.compile(definition, catalog)
}

private fun MetadataSession.applicationCompilationInput(
    application: JsonNode,
): Pair<LsiApplicationDefinition, ApplicationCatalog> {
    val libraryIds = application.arrayOrEmpty("libraryIds", mapper).longItems()
    val libraries = libraryIds.map(::applicationLibrary)
    val definition = LsiApplicationSpec(
        identityMode = ApplicationIdentityMode.valueOf(application.requiredText("identityMode")),
        libraryIds = libraryIds,
        infrastructure = application.arrayOrEmpty("infrastructure", mapper).infrastructureSelections(),
        configuration = application.arrayOrEmpty("configuration", mapper).applicationConfigurations(),
        pipeline = application.objectOrEmpty("pipeline", mapper).toApplicationPipeline(mapper),
    ).resolve(
        applicationId = application.requiredText("applicationCode"),
        displayName = application.requiredText("name"),
        libraries = libraries,
    )
    val catalog = DefaultApplicationCatalog.value.copy(libraries = libraries)
    return definition to catalog
}

private fun MetadataSession.requireEditableApplication(id: Long) {
    val sql = "SELECT contributor_id FROM $schema.studio_application WHERE id = ?"
    val contributor = connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows -> if (rows.next()) rows.getString(1) else null }
    } ?: notFound("应用不存在: $id")
    requireEditable(contributor)
}

private fun MetadataSession.insertApplication(command: JsonNode): Long {
    val sql = """
        INSERT INTO $schema.studio_application
            (application_code, name, contributor_id, identity_mode, library_ids, infrastructure, configuration,
             pipeline, frontend_source_directory, backend_migration_directory, status)
        VALUES (?, ?, ?, ?, CAST(? AS JSONB), CAST(? AS JSONB), CAST(? AS JSONB), CAST(? AS JSONB), ?, ?, 1)
        RETURNING id
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setString(1, command.requiredText("applicationCode"))
        statement.setString(2, command.requiredText("name"))
        statement.setString(3, editableContributorId)
        statement.setString(4, command.optionalText("identityMode") ?: "EXTERNAL_JWT")
        statement.setString(5, mapper.writeValueAsString(command.arrayOrEmpty("libraryIds", mapper)))
        statement.setString(6, mapper.writeValueAsString(command.arrayOrEmpty("infrastructure", mapper)))
        statement.setString(7, mapper.writeValueAsString(command.arrayOrEmpty("configuration", mapper)))
        statement.setString(8, mapper.writeValueAsString(command.objectOrEmpty("pipeline", mapper)))
        statement.setString(9, command.optionalText("frontendSourceDirectory"))
        statement.setString(10, command.optionalText("backendMigrationDirectory"))
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun MetadataSession.updateApplication(id: Long, command: JsonNode) {
    val sql = """
        UPDATE $schema.studio_application
        SET application_code = ?, name = ?, identity_mode = ?, library_ids = CAST(? AS JSONB),
            infrastructure = CAST(? AS JSONB), configuration = CAST(? AS JSONB), pipeline = CAST(? AS JSONB),
            frontend_source_directory = ?, backend_migration_directory = ?, status = 1,
            update_time = CURRENT_TIMESTAMP
        WHERE id = ?
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        statement.setString(1, command.requiredText("applicationCode"))
        statement.setString(2, command.requiredText("name"))
        statement.setString(3, command.optionalText("identityMode") ?: "EXTERNAL_JWT")
        statement.setString(4, mapper.writeValueAsString(command.arrayOrEmpty("libraryIds", mapper)))
        statement.setString(5, mapper.writeValueAsString(command.arrayOrEmpty("infrastructure", mapper)))
        statement.setString(6, mapper.writeValueAsString(command.arrayOrEmpty("configuration", mapper)))
        statement.setString(7, mapper.writeValueAsString(command.objectOrEmpty("pipeline", mapper)))
        statement.setString(8, command.optionalText("frontendSourceDirectory"))
        statement.setString(9, command.optionalText("backendMigrationDirectory"))
        statement.setLong(10, id)
        if (statement.executeUpdate() != 1) notFound("应用不存在: $id")
    }
}

private fun MetadataSession.hasOtherApplication(id: Long?, code: String): Boolean {
    val idFilter = if (id == null) "" else "AND id <> ?"
    return exists("SELECT 1 FROM $schema.studio_application WHERE application_code = ? $idFilter") {
        setString(1, code)
        if (id != null) setLong(2, id)
    }
}

private fun MetadataSession.applicationLibrary(id: Long): LsiLibraryDefinition {
    val sql = """
        SELECT definition.id, definition.code, definition.display_name, definition.version, definition.status, library.spec
        FROM $schema.library_definition library
        INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
        WHERE library.id = ? AND definition.status = 1
    """.trimIndent()
    val library = connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("应用选择的 Library 不存在或已停用: $id")
            val spec = mapper.readTree(rows.getString("spec"))
            LsiLibraryDefinition(
                id = rows.getLong("id"),
                code = rows.getString("code"),
                displayName = rows.getString("display_name"),
                version = rows.getInt("version"),
                status = rows.getInt("status"),
                spec = spec.toApplicationLibrarySpec(),
                features = applicationLibraryFeatures(rows.getLong("id")),
            )
        }
    }
    if (!library.spec.applicationSelectable) badRequest("Library 不允许应用选择: ${library.code}")
    return library
}

private fun MetadataSession.applicationLibraryFeatures(libraryId: Long): List<LsiLibraryFeature> {
    val sql = """
        SELECT id, library_id, parent_id, feature_code, name, description
        FROM $schema.library_feature
        WHERE library_id = ?
        ORDER BY feature_code
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, libraryId)
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) {
                    add(
                        LsiLibraryFeature(
                            id = rows.getLong("id"),
                            libraryId = rows.getLong("library_id"),
                            parentId = rows.getLong("parent_id").takeUnless { rows.wasNull() },
                            featureCode = rows.getString("feature_code"),
                            name = rows.getString("name"),
                            description = rows.getString("description"),
                        ),
                    )
                }
            }
        }
    }
}

private fun JsonNode.toApplicationLibrarySpec(): LsiLibrarySpec = LsiLibrarySpec(
    schemaVersion = get("schemaVersion")?.intValue() ?: 3,
    description = optionalText("description"),
    dependency = optionalText("dependency")?.takeIf(String::isNotBlank)
        ?: badRequest("Library 缺少目标模块 dependency，不能生成应用"),
    scanPackage = requiredText("scanPackage"),
    packagePrefix = requiredText("packagePrefix"),
    kind = optionalText("kind")?.let(LibraryKind::valueOf) ?: LibraryKind.BUSINESS,
    runtimeDependencies = stringItems("runtimeDependencies"),
    supportedIdentityModes = stringItems("supportedIdentityModes")
        .map(ApplicationIdentityMode::valueOf)
        .toSet()
        .ifEmpty { ApplicationIdentityMode.entries.toSet() },
    applicationSelectable = booleanOrDefault("applicationSelectable", true),
)

private fun JsonNode.toInfrastructureSelection(): LsiInfrastructureSelection = LsiInfrastructureSelection(
    capability = requiredText("capability"),
    providerId = requiredText("providerId"),
    dependency = requiredText("dependency"),
)

private fun JsonNode.toApplicationPipeline(mapper: ObjectMapper): LsiDeploymentPipeline {
    val backend = objectOrEmpty("backend", mapper).toRepositoryContext()
    val frontend = get("frontend")
        ?.takeUnless(JsonNode::isNull)
        ?.let { value ->
            if (value !is ObjectNode) badRequest("pipeline.frontend 必须是 JSON 对象")
            LsiFrontendPipeline(
                repository = value.requiredObject("repository").toRepositoryContext(),
            )
        }
    return LsiDeploymentPipeline(backend = backend, frontend = frontend)
}

private fun ObjectNode.toRepositoryContext(): LsiRepositoryContext = LsiRepositoryContext(
    url = optionalText("url"),
    branch = optionalText("branch") ?: "main",
    contextPath = optionalText("contextPath") ?: ".",
)

private fun JsonNode.toApplicationConfiguration(): LsiApplicationConfigEntry = LsiApplicationConfigEntry(
    path = requiredText("path"),
    profile = ApplicationConfigProfile.valueOf(optionalText("profile") ?: ApplicationConfigProfile.COMMON.name),
    source = ApplicationConfigSource.valueOf(requiredText("source")),
    value = requiredText("value"),
    defaultValue = optionalText("defaultValue"),
    description = optionalText("description"),
    sensitive = booleanOrDefault("sensitive", false),
)

private fun ApplicationConfigurationDescriptor.toCommand(): StudioApplicationConfigEntryCommand =
    StudioApplicationConfigEntryCommand(
        path = path,
        profile = StudioApplicationConfigProfile.valueOf(profile.name),
        source = StudioApplicationConfigSource.valueOf(source.name),
        value = value,
        defaultValue = defaultValue,
        description = description,
        sensitive = sensitive,
    )

private fun JsonNode.stringItems(name: String): List<String> = (get(name) as? ArrayNode)
    ?.stringItems()
    .orEmpty()

private fun ArrayNode.longItems(): List<Long> = buildList {
    this@longItems.forEach { item ->
        if (!item.isIntegralNumber) {
            badRequest("应用库 ID 不合法")
        }
        add(item.asLong())
    }
}

private fun ArrayNode.stringItems(): List<String> = buildList {
    this@stringItems.forEach { item -> add(item.stringValue()) }
}

private fun ArrayNode.infrastructureSelections(): List<LsiInfrastructureSelection> = buildList {
    this@infrastructureSelections.forEach { item -> add(item.toInfrastructureSelection()) }
}

private fun ArrayNode.applicationConfigurations(): List<LsiApplicationConfigEntry> = buildList {
    this@applicationConfigurations.forEach { item -> add(item.toApplicationConfiguration()) }
}

private fun ResultSet.toApplication(mapper: tools.jackson.databind.ObjectMapper): ObjectNode = mapper.createObjectNode().apply {
    put("id", getLong("id"))
    put("applicationCode", getString("application_code"))
    put("name", getString("name"))
    put("identityMode", getString("identity_mode"))
    set("libraryIds", mapper.readArray(getString("library_ids")))
    set("infrastructure", mapper.readArray(getString("infrastructure")))
    set("configuration", mapper.readArray(getString("configuration")))
    set("pipeline", mapper.readObject(getString("pipeline")).withApplicationPipelineDefaults(mapper))
    putNullable("frontendSourceDirectory", getString("frontend_source_directory"))
    putNullable("backendMigrationDirectory", getString("backend_migration_directory"))
    put("status", getInt("status"))
    put("contributorId", getString("contributor_id"))
}

private fun ObjectNode.withApplicationPipelineDefaults(mapper: ObjectMapper): ObjectNode {
    if (!has("backend") || get("backend") !is ObjectNode) {
        set("backend", mapper.createObjectNode().apply {
            putNull("url")
            put("branch", "main")
            put("contextPath", ".")
        })
    } else {
        val backend = get("backend") as ObjectNode
        backend.putNullable("url", backend.optionalText("url"))
        if (!backend.has("branch")) backend.put("branch", "main")
        if (!backend.has("contextPath")) backend.put("contextPath", ".")
    }
    if (!has("frontend")) putNull("frontend")
    return this
}
