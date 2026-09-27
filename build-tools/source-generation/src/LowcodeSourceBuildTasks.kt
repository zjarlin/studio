package site.addzero.toolchain.lowcode

import io.ktor.server.config.yaml.YamlConfig
import org.jetbrains.amper.plugins.Classpath
import org.jetbrains.amper.plugins.Input
import org.jetbrains.amper.plugins.Output
import org.jetbrains.amper.plugins.TaskAction
import org.flywaydb.core.Flyway
import org.postgresql.ds.PGSimpleDataSource
import site.addzero.ddlgenerator.core.dialect.AutoDdlDialects
import site.addzero.ddlgenerator.core.diff.SchemaDiffPlanner
import site.addzero.ddlgenerator.core.model.AutoDdlSchema
import site.addzero.ddlgenerator.core.options.AutoDdlDiffOptions
import site.addzero.ddlgenerator.core.options.AutoDdlOptions
import site.addzero.ddlgenerator.jdbc.JdbcAutoDdlSchemaAdapter
import site.addzero.util.DatabaseMetadataReader
import site.addzero.util.db.DatabaseType
import site.addzero.platform.lowcode.generator.LowcodeGeneratedFile
import site.addzero.platform.lowcode.generator.LowcodeGeneratedFileKind
import site.addzero.ddl.compiler.DdlCompiler
import site.addzero.ddl.compiler.SqliteDdlRenderer
import site.addzero.ddl.compiler.SqliteSchemaDiff
import site.addzero.ddlgenerator.core.diff.CreateTable
import site.addzero.platform.lowcode.generator.LowcodeMetadata
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseConfig
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshot
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeModuleCompiler
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationGenerator
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractDialect
import site.addzero.platform.lowcode.generator.LowcodeSourceCompiler
import site.addzero.platform.lowcode.generator.entitySourceContributorId
import site.addzero.platform.lowcode.generator.LowcodeDtoSourceGenerator
import site.addzero.platform.lowcode.generator.LowcodeDictionaryEnumSourceGenerator
import site.addzero.platform.lowcode.generator.LowcodeConstantSourceGenerator
import site.addzero.platform.lowcode.generator.LowcodeFeatureControllerSourceGenerator
import site.addzero.platform.lowcode.generator.LowcodeFeatureServiceSourceGenerator
import site.addzero.platform.lowcode.generator.ConventionFileSourceGenerator
import site.addzero.platform.lowcode.generator.SourceTemplateCatalog
import site.addzero.platform.lowcode.generator.SourceTemplateKind
import site.addzero.platform.lowcode.generator.STUDIO_GENERATED_MARKER
import site.addzero.platform.lowcode.generator.generatedByStudio
import site.addzero.platform.lowcode.generator.restrictToContributors
import site.addzero.studio.runtime.GenerationTargetProfile
import site.addzero.studio.runtime.GENERATION_TARGET_PROFILE_RESOURCE
import site.addzero.studio.runtime.GenerationTargetProfiles
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_RESOURCE
import site.addzero.studio.runtime.MetadataContributor
import site.addzero.studio.runtime.MetadataContributors
import site.addzero.studio.runtime.metadataSnapshotResource
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.nio.file.Path
import java.nio.file.Paths
import java.sql.Connection
import java.sql.DriverManager
import java.nio.file.Files
import kotlin.io.path.ExperimentalPathApi
import kotlin.io.path.createDirectories
import kotlin.io.path.createParentDirectories
import kotlin.io.path.copyTo
import kotlin.io.path.deleteExisting
import kotlin.io.path.deleteRecursively
import kotlin.io.path.exists
import kotlin.io.path.isDirectory
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.readText
import kotlin.io.path.relativeTo
import kotlin.io.path.walk
import kotlin.io.path.writeText

/** 合并模块资源与当前 contributor 的运行时契约。 */
@TaskAction
@OptIn(ExperimentalPathApi::class)
fun packageContributorMetadata(
    @Input contributorMetadataMigrationDirectory: Path,
    @Input contributorIndex: Path,
    @Input generationTargetProfile: Path,
    @Input sourceTemplateDirectory: Path,
    @Input metadataSnapshot: Path,
    @Input moduleResourcesDirectory: Path,
    @Output generatedResourcesDirectory: Path,
) {
    val contributorManifest = moduleResourcesDirectory.resolve(METADATA_CONTRIBUTOR_RESOURCE)
    val contributor = readContributor(contributorManifest)
    generatedResourcesDirectory.deleteRecursively()
    copyModuleResources(moduleResourcesDirectory, generatedResourcesDirectory)
    removeStaleGeneratedRuntimeContracts(generatedResourcesDirectory)
    copyContributorMetadata(contributor, contributorMetadataMigrationDirectory, generatedResourcesDirectory)
    val snapshot = readMetadataSnapshotValue(metadataSnapshot, contributor)
    val targetModule = resolveTargetModule(contributor.id, contributorManifest, contributorIndex)
    writeRuntimeContract(snapshot.metadata, contributor.id, targetModule, generatedResourcesDirectory)
    val snapshotResource = generatedResourcesDirectory.resolve(metadataSnapshotResource(contributor.id))
    snapshotResource.createParentDirectories()
    snapshotResource.writeText(LowcodeMetadataSnapshots.encode(snapshot))
    val profile = readGenerationTargetProfile(generationTargetProfile)
    val profileResource = generatedResourcesDirectory.resolve(GENERATION_TARGET_PROFILE_RESOURCE)
    profileResource.createParentDirectories()
    profileResource.writeText(GenerationTargetProfiles.encode(profile))
    copySourceTemplates(contributor.id, sourceTemplateDirectory, generatedResourcesDirectory)
}

private fun removeStaleGeneratedRuntimeContracts(generatedResourcesDirectory: Path) {
    for (dialect in LowcodeRuntimeContractDialect.entries) {
        val migrationDirectory = generatedResourcesDirectory.resolve(dialect.migrationDirectory)
        if (!migrationDirectory.isDirectory()) {
            continue
        }
        migrationDirectory.listDirectoryEntries("$RUNTIME_CONTRACT_MIGRATION_PREFIX*.sql")
            .filter { path ->
                path.readText().lineSequence().firstOrNull() == LowcodeRuntimeContractMigrationGenerator.GENERATED_MARKER
            }
            .sorted()
            .forEach(Path::deleteExisting)
    }
}

/** 从版本化元数据离线生成首次建库候选；不覆盖已经发布的 Flyway 迁移。 */
@TaskAction
fun generateSqliteBaseline(
    @Input contributorManifest: Path,
    @Input metadataSnapshot: Path,
    @Output generatedMigrationDirectory: Path,
) {
    val contributor = readContributor(contributorManifest)
    val snapshot = readMetadataSnapshotValue(metadataSnapshot, contributor)
    val schema = DdlCompiler.compile(snapshot.metadata.models.filter { it.contributorId == contributor.id })
    val statements = SqliteDdlRenderer.render(schema.tables.map(::CreateTable))
    generatedMigrationDirectory.createDirectories()
    generatedMigrationDirectory.resolve("candidate.sql").writeText(
        generatedByStudio(statements.joinToString("\n\n", postfix = "\n"), extensionName = "sql"),
    )
    val ownModels = snapshot.metadata.models.filter { it.contributorId == contributor.id }.map { it.modelCode }.toSet()
    val dictionaries = snapshot.metadata.dictionaries.filter { it.ownerModelCode in ownModels }.sortedBy { it.dictionaryCode }
    if (dictionaries.isNotEmpty()) {
        val availableTables = snapshot.metadata.models.map { it.tableName }.toSet()
        require("system_dict_type" in availableTables && "system_dict_data" in availableTables) {
            "字典种子要求 contributor 依赖包含运行时字典表"
        }
        val ownsDictionaryTables = schema.tables.any { it.name == "system_dict_type" }
        var itemId = 8_100_000_000_000L
        val inserts = dictionaries.flatMapIndexed { index, dictionary ->
            val id = 8_000_000_000_000L + index
            if (!ownsDictionaryTables) {
                val code = sqliteString(dictionary.dictionaryCode)
                // 扩展字典使用 SQLite 的整数主键分配，保留基础模块已发布的种子 ID。
                return@flatMapIndexed listOf("""
                    INSERT INTO system_dict_type (name, type, status, deleted, create_time)
                    SELECT ${sqliteString(dictionary.name)}, $code, 1, 0, CURRENT_TIMESTAMP
                    WHERE NOT EXISTS (SELECT 1 FROM system_dict_type WHERE type=$code AND deleted=0);
                """.trimIndent()) + dictionary.items.sortedWith(compareBy({ it.orderNo }, { it.value })).map { item ->
                    val value = sqliteString(item.value)
                    """
                        INSERT INTO system_dict_data (dict_type, label, value, sort, status, deleted, create_time)
                        SELECT $code, ${sqliteString(item.label)}, $value, ${item.orderNo}, 1, 0, CURRENT_TIMESTAMP
                        WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type=$code AND value=$value AND deleted=0);
                    """.trimIndent()
                }
            }
            listOf("""
                INSERT INTO system_dict_type (id, name, type, status, deleted, create_time)
                VALUES ($id, ${sqliteString(dictionary.name)}, ${sqliteString(dictionary.dictionaryCode)}, 1, 0, CURRENT_TIMESTAMP);
            """.trimIndent()) + dictionary.items.sortedWith(compareBy({ it.orderNo }, { it.value })).map { item ->
                """
                    INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, create_time)
                    VALUES (${itemId++}, ${sqliteString(dictionary.dictionaryCode)}, ${sqliteString(item.label)}, ${sqliteString(item.value)}, ${item.orderNo}, 1, 0, CURRENT_TIMESTAMP);
                """.trimIndent()
            }
        }
        generatedMigrationDirectory.resolve("dictionary-seed.sql").writeText(
            generatedByStudio(inserts.joinToString("\n\n", postfix = "\n"), extensionName = "sql"),
        )
    }
}

private fun sqliteString(value: String): String = "'${value.replace("'", "''")}'"

/** 从显式文件快照只读生成增量候选，文件内容变化由 Toolchain 输入指纹追踪。 */
@TaskAction
fun generateSqliteMigration(
    @Input contributorManifest: Path,
    @Input metadataSnapshot: Path,
    @Input databaseSnapshot: Path?,
    @Output generatedMigrationDirectory: Path,
) {
    val database = requireNotNull(databaseSnapshot) {
        "请配置 plugins.source-generation.sqliteSchemaSnapshot 为独立 SQLite 文件快照"
    }.toAbsolutePath()
    require(Files.isRegularFile(database)) { "SQLite 结构快照不存在: $database" }
    require(listOf("-wal", "-journal").none { Files.exists(Path.of(database.toString() + it)) }) {
        "请使用 SQLite backup 或 checkpoint 后的独立快照，不直接读取活动数据库"
    }
    val contributor = readContributor(contributorManifest)
    val snapshot = readMetadataSnapshotValue(metadataSnapshot, contributor)
    val desired = DdlCompiler.compile(snapshot.metadata.models.filter { it.contributorId == contributor.id })
    val statements = DriverManager.getConnection("jdbc:sqlite:${database.toUri()}?mode=ro&immutable=1").use { connection ->
        connection.autoCommit = false
        val operations = SqliteSchemaDiff.plan(connection, desired)
        SqliteDdlRenderer.render(operations)
    }
    generatedMigrationDirectory.createDirectories()
    val content = if (statements.isEmpty()) "-- SQLite 结构已与元数据一致。\n" else
        "-- SQLite 增量候选；审核后分配新的不可变 Flyway 版本。\n" + statements.joinToString("\n\n", postfix = "\n")
    generatedMigrationDirectory.resolve("candidate.sql").writeText(content)
}

private fun writeRuntimeContract(
    metadata: LowcodeMetadata,
    contributorId: String,
    targetModule: String,
    generatedResourcesDirectory: Path,
) {
    val models = metadata.models.filter { model -> model.contributorId == contributorId }
    val routes = LowcodeSourceCompiler.resolveRouteBindings(
        bindings = metadata.routeBindings.filter { binding -> binding.contributorId == contributorId },
        models = metadata.models,
        modelsRequiringRoutes = models.filter { model -> model.routeConfig != null },
        dtoDefinitions = metadata.dtoDefinitions,
    ).map { binding -> binding.route }
    val contracts = metadata.contracts
        .filter { contract -> contract.contributorId == contributorId }
        .map { contract -> LowcodeSourceCompiler.resolveContract(contract, metadata.models, metadata.dtoDefinitions) }
    for (dialect in LowcodeRuntimeContractDialect.entries) {
        val migration = LowcodeRuntimeContractMigrationGenerator.generate(targetModule, routes, contracts, dialect)
        val relativePath = migration.relativePath.removePrefix("src/main/resources/")
        val target = generatedResourcesDirectory.resolve(relativePath)
        target.createParentDirectories()
        target.writeText(migration.content)
    }
}

private fun resolveTargetModule(
    contributorId: String,
    contributorManifest: Path,
    contributorIndex: Path,
): String {
    val indexPath = contributorIndex.toAbsolutePath().normalize()
    val indexDirectory = requireNotNull(indexPath.parent) { "contributor index 缺少父目录: $indexPath" }
    val repositoryRoot = requireNotNull(indexDirectory.parent) { "contributor index 无法解析仓库根目录: $indexPath" }
    val index = configurationObjectMapper.readValue(indexPath.toFile(), ContributorIndex::class.java)
    val relativePath = requireNotNull(index.contributors[contributorId]) {
        "contributor index 缺少当前模块: $contributorId"
    }
    val indexedRoot = resolveContributorRoot(repositoryRoot, contributorId, relativePath)
    require(indexedRoot == contributorRoot(contributorManifest.toAbsolutePath().normalize())) {
        "contributor index 中 $contributorId 指向 $indexedRoot，与当前模块不一致"
    }
    return ":" + Paths.get(relativePath).joinToString(":")
}

private fun copySourceTemplates(
    contributorId: String,
    sourceDirectory: Path,
    generatedResourcesDirectory: Path,
) {
    val templates = SourceTemplateCatalog.read(sourceDirectory)
    SourceTemplateKind.entries.forEach { kind ->
        val target = generatedResourcesDirectory.resolve(kind.resourcePath(contributorId))
        target.createParentDirectories()
        target.writeText(templates.source(kind))
    }
}

@OptIn(ExperimentalPathApi::class)
internal fun copyContributorMetadata(
    contributor: MetadataContributor,
    sourceDirectory: Path,
    generatedResourcesDirectory: Path,
) {
    val expectedLocation = "classpath:db/studio/metadata/${contributor.id}"
    require(contributor.migrationLocation == expectedLocation) {
        "元数据贡献迁移位置必须是 $expectedLocation"
    }
    val targetDirectory = generatedResourcesDirectory.resolve(expectedLocation.removePrefix("classpath:"))
    targetDirectory.createDirectories()
    sourceDirectory.walk()
        .filter { path -> path.toFile().isFile && path.fileName.toString().endsWith(".sql") }
        .sortedBy { path -> path.relativeTo(sourceDirectory).toString() }
        .forEach { source ->
            val target = targetDirectory.resolve(source.relativeTo(sourceDirectory))
            target.createParentDirectories()
            source.toFile().copyTo(target.toFile(), overwrite = true)
        }
}

@OptIn(ExperimentalPathApi::class)
internal fun copyModuleResources(
    sourceDirectory: Path,
    generatedResourcesDirectory: Path,
) {
    if (!sourceDirectory.exists()) {
        return
    }
    sourceDirectory.walk()
        .filter { path -> path.toFile().isFile }
        .sortedBy { path -> path.relativeTo(sourceDirectory).toString() }
        .forEach { source ->
            val target = generatedResourcesDirectory.resolve(source.relativeTo(sourceDirectory))
            target.createParentDirectories()
            source.copyTo(target, overwrite = true)
        }
}

@TaskAction
fun generateLowcodeMigration(
    @Input currentContributorManifest: Path,
    @Input currentContributorMigrationDirectory: Path,
    @Input contributorIndex: Path,
    @Input contributorClasspath: Classpath,
    @Input platformMigrationDirectory: Path,
    @Input developmentDatabaseConfig: Path,
    @Output publishedContributorDirectory: Path,
    @Output generatedMigrationDirectory: Path,
) {
    val contributors = contributorClosure(
        currentContributorManifest,
        currentContributorMigrationDirectory,
        contributorIndex,
        contributorClasspath,
    )
    val publishedMigrations = extractPublishedContributorMigrations(
        contributors.publishedArtifacts,
        publishedContributorDirectory,
    )
    val contributorId = contributors.current.id
    val diff = lowcodeSchemaDiff(
        contributorId,
        platformMigrationDirectory,
        contributors,
        publishedMigrations,
        developmentDatabaseConfig,
    )
    generatedMigrationDirectory.toFile().mkdirs()
    generatedMigrationDirectory.resolve("candidate.sql").writeText(
        if (diff.statements.isEmpty()) {
            "-- 数据库结构已与低代码元数据一致。\n"
        } else {
            "-- ddlgenerator 生成的候选迁移；审核后再分配不可变的 Flyway 版本。\n" +
                diff.statements.joinToString(separator = "\n", postfix = "\n")
        },
    )
}

@TaskAction
fun verifyLowcodeSchema(
    @Input currentContributorManifest: Path,
    @Input currentContributorMigrationDirectory: Path,
    @Input contributorIndex: Path,
    @Input contributorClasspath: Classpath,
    @Input platformMigrationDirectory: Path,
    @Input developmentDatabaseConfig: Path,
    @Output publishedContributorDirectory: Path,
) {
    val contributors = contributorClosure(
        currentContributorManifest,
        currentContributorMigrationDirectory,
        contributorIndex,
        contributorClasspath,
    )
    val publishedMigrations = extractPublishedContributorMigrations(
        contributors.publishedArtifacts,
        publishedContributorDirectory,
    )
    val contributorId = contributors.current.id
    val diff = lowcodeSchemaDiff(
        contributorId,
        platformMigrationDirectory,
        contributors,
        publishedMigrations,
        developmentDatabaseConfig,
    )
    check(diff.operations.isEmpty()) {
        "低代码元数据与数据库结构不一致，请运行 generateLowcodeMigration 并审核候选 SQL：\n${diff.statements.joinToString("\n")}"
    }
}

/** 未知协议必须报错，不能对目标库发送 PostgreSQL DDL。 */
private fun resolveAutoDdlDatabaseType(jdbcUrl: String): DatabaseType =
    requireNotNull(DatabaseType.fromUrl(jdbcUrl)) { "AutoDDL 不支持当前 JDBC 协议" }

private data class LowcodeSchemaDiff(
    val operations: List<site.addzero.ddlgenerator.core.diff.AutoDdlOperation>,
    val statements: List<String>,
)

private fun lowcodeSchemaDiff(
    contributorId: String,
    platformMigrationDirectory: Path,
    contributors: ContributorClosure,
    publishedMigrations: Map<String, Path>,
    developmentDatabaseConfig: Path,
): LowcodeSchemaDiff {
    val metadataDatabaseConfig = databaseConfig(developmentDatabaseConfig = developmentDatabaseConfig)
    val metadataDataSource = metadataDatabaseConfig.toDataSource()
    migrateMetadata(
        metadataDataSource,
        metadataDatabaseConfig.schema.requiredStudioSchema(),
        platformMigrationDirectory,
        contributors,
        publishedMigrations,
    )
    val metadata = metadataDataSource.connection.use(LowcodeMetadataDatabaseReader::read)
        .restrictToContributors(contributors.ids)
    val desired = DdlCompiler.compile(
        metadata.models.filter { model -> model.contributorId == contributorId },
    )
    val targetDatabase = autoDdlTargetDatabaseConfig(developmentDatabaseConfig = developmentDatabaseConfig)
    val metadataReader = DatabaseMetadataReader(
        url = targetDatabase.database.jdbcUrl,
        username = targetDatabase.database.username,
        password = targetDatabase.database.password,
    )
    val tables = metadataReader.getTableMetaData(schema = targetDatabase.schema)
    val foreignKeys = metadataReader.getForeignKeysMetadata(schema = targetDatabase.schema)
    val indexes = metadataReader.getIndexMetadata(schema = targetDatabase.schema)
    val actual = JdbcAutoDdlSchemaAdapter.from(tables, foreignKeys, indexes)
        .forDesiredSchema(desired)
    val operations = SchemaDiffPlanner.plan(
        desired,
        actual,
        AutoDdlDiffOptions(
            ddlOptions = AutoDdlOptions(
                includeForeignKeys = false,
                includeIndexes = false,
                includeComments = true,
                includeSequences = false,
            ),
            allowDestructiveChanges = false,
        ),
    )
    val databaseType = resolveAutoDdlDatabaseType(targetDatabase.database.jdbcUrl)
    val dialect = AutoDdlDialects.require(databaseType)
    return LowcodeSchemaDiff(operations, dialect.render(operations))
}

private fun AutoDdlSchema.forDesiredSchema(desired: AutoDdlSchema): AutoDdlSchema {
    val desiredTables = desired.tables.associateBy { table -> table.name.lowercase() }
    return copy(
        tables = tables.mapNotNull { actualTable ->
            val desiredTable = desiredTables[actualTable.name.lowercase()] ?: return@mapNotNull null
            val desiredColumns = desiredTable.columns.associateBy { column -> column.name.lowercase() }
            actualTable.copy(
                columns = actualTable.columns.map { actualColumn ->
                    val desiredColumn = desiredColumns[actualColumn.name.lowercase()] ?: return@map actualColumn
                    actualColumn.copy(
                        defaultValue = desiredColumn.defaultValue,
                        primaryKey = desiredColumn.primaryKey,
                        autoIncrement = desiredColumn.autoIncrement,
                        sequenceName = desiredColumn.sequenceName,
                        nativeTypeHint = desiredColumn.nativeTypeHint,
                    )
                },
                foreignKeys = emptyList(),
                indexes = emptyList(),
            )
        },
        sequences = emptyList(),
    )
}

/**
 * 把当前 contributor 编译为确定性源码和可编辑脚手架期望值。
 */
@TaskAction
@OptIn(ExperimentalPathApi::class)
fun compileLowcodeSources(
    @Input contributorManifest: Path,
    @Input generationTargetProfile: Path,
    @Input sourceTemplateDirectory: Path,
    @Input metadataSnapshot: Path,
    @Input sourceMetadataSnapshots: List<Path>,
    @Input contributorIndex: Path,
    @Input contributorClasspath: Classpath,
    @Output compiledSourceDirectory: Path,
    @Output scaffoldSourceDirectory: Path,
) {
    val contributor = readContributor(contributorManifest)
    val contributorId = contributor.id
    val contributors = contributorClosure(
        currentContributorManifest = contributorManifest,
        currentContributorMigrationDirectory = null,
        contributorIndex = contributorIndex,
        contributorClasspath = contributorClasspath,
    )
    val targetProfile = readGenerationTargetProfile(generationTargetProfile)
    requirePublishedTargetProfile(contributors.publishedArtifacts, targetProfile)
    val metadata = readCompilationMetadata(
        metadataSnapshot = metadataSnapshot,
        sourceMetadataSnapshots = sourceMetadataSnapshots,
        contributor = contributor,
        publishedSnapshots = contributors.publishedArtifacts.map(PublishedContributorArtifact::snapshot),
    )
    val templates = SourceTemplateCatalog.read(sourceTemplateDirectory)
    val files = metadata.generatedFiles(contributorId, targetProfile, templates)
    compiledSourceDirectory.deleteRecursively()
    scaffoldSourceDirectory.deleteRecursively()
    files.filter(LowcodeGeneratedFile::isCompiledSource)
        .forEach { file -> file.writeGeneratedSource(compiledSourceDirectory) }
    files.filter(LowcodeGeneratedFile::isEditableScaffold)
        .forEach { file -> file.writeGeneratedSource(scaffoldSourceDirectory) }
}

/** 显式重放迁移并更新版本化的 canonical metadata snapshot。 */
@TaskAction
fun refreshLowcodeMetadata(
    @Input currentContributorManifest: Path,
    @Input currentContributorMigrationDirectory: Path,
    @Input contributorIndex: Path,
    @Input contributorClasspath: Classpath,
    @Input platformMigrationDirectory: Path,
    @Input developmentDatabaseConfig: Path,
    @Input metadataSnapshot: Path,
    @Output publishedContributorDirectory: Path,
) {
    val contributors = contributorClosure(
        currentContributorManifest,
        currentContributorMigrationDirectory,
        contributorIndex,
        contributorClasspath,
    )
    val publishedMigrations = extractPublishedContributorMigrations(
        contributors.publishedArtifacts,
        publishedContributorDirectory,
    )
    val databaseConfig = databaseConfig(developmentDatabaseConfig = developmentDatabaseConfig)
    val dataSource = databaseConfig.toDataSource()
    migrateMetadata(
        dataSource,
        databaseConfig.schema.requiredStudioSchema(),
        platformMigrationDirectory,
        contributors,
        publishedMigrations,
    )
    val metadata = dataSource.connection.use(LowcodeMetadataDatabaseReader::read)
        .restrictToContributors(contributors.ids)
    val snapshot = LowcodeMetadataSnapshot(
        contributorId = contributors.current.id,
        contributorIds = contributors.ordered.map(MetadataContributor::id),
        metadata = metadata,
    )
    metadataSnapshot.createParentDirectories()
    metadataSnapshot.writeText(LowcodeMetadataSnapshots.encode(snapshot))
}

/**
 * 只读宿主源码校验脚手架签名；这一段不连接数据库，也不运行 Flyway。
 */
@TaskAction
@OptIn(ExperimentalPathApi::class)
fun validateLowcodeSources(
    @Input compiledSourceDirectory: Path,
    @Input scaffoldSourceDirectory: Path,
    @Input sourceDirectory: Path,
    @Output generatedSourceDirectory: Path,
) {
    validateMaterializedSources(
        sourceRoot = sourceDirectory,
        expected = readEditableScaffolds(scaffoldSourceDirectory),
    )
    copyGeneratedSources(compiledSourceDirectory, generatedSourceDirectory)
}

private fun LowcodeMetadata.generatedFiles(
    contributorId: String,
    targetProfile: GenerationTargetProfile,
    templates: SourceTemplateCatalog,
): List<LowcodeGeneratedFile> {
    return LowcodeModuleCompiler.generate(
        metadata = this,
        contributorId = contributorId,
        targetProfile = targetProfile,
        templates = templates,
    )
}

/**
 * 显式同步当前 contributor 可编辑的 Controller、ServiceImpl 和约定文件。
 */
@TaskAction
fun materializeLowcodeSources(
    @Input contributorManifest: Path,
    @Input generationTargetProfile: Path,
    @Input sourceTemplateDirectory: Path,
    @Input metadataSnapshot: Path,
    @Input sourceDirectory: Path,
) {
    val contributor = readContributor(contributorManifest)
    val contributorId = contributor.id
    val metadata = readMetadataSnapshot(metadataSnapshot, contributor)
    val targetProfile = readGenerationTargetProfile(generationTargetProfile)
    val templates = SourceTemplateCatalog.read(sourceTemplateDirectory)
    val files = metadata.generatedFiles(contributorId, targetProfile, templates)
    val sources = files.filter(LowcodeGeneratedFile::isEditableScaffold)
    synchronizeMaterializedSources(sourceDirectory, sources)
}

private fun readGenerationTargetProfile(path: Path): GenerationTargetProfile =
    configurationObjectMapper.readValue(path.toFile(), GenerationTargetProfile::class.java)

private fun readMetadataSnapshot(path: Path, contributor: MetadataContributor): LowcodeMetadata {
    return readMetadataSnapshotValue(path, contributor).metadata
}

private fun readMetadataSnapshotValue(
    path: Path,
    contributor: MetadataContributor,
): LowcodeMetadataSnapshot {
    val snapshot = LowcodeMetadataSnapshots.decode(path.readText())
    require(snapshot.contributorId == contributor.id) {
        "元数据快照归属 ${snapshot.contributorId} 与当前 manifest ${contributor.id} 不一致"
    }
    require(snapshot.contributorIds.containsAll(contributor.requires)) {
        "元数据快照 ${contributor.id} 缺少 manifest.requires: " +
            (contributor.requires - snapshot.contributorIds.toSet()).sorted().joinToString()
    }
    return snapshot
}

private fun readCompilationMetadata(
    metadataSnapshot: Path,
    sourceMetadataSnapshots: List<Path>,
    contributor: MetadataContributor,
    publishedSnapshots: List<LowcodeMetadataSnapshot>,
): LowcodeMetadata {
    val metadataCatalogs = listOf(readMetadataSnapshot(metadataSnapshot, contributor)) +
        publishedSnapshots.map(LowcodeMetadataSnapshot::metadata)
    val metadata = mergeCompilationMetadata(metadataCatalogs)
    if (sourceMetadataSnapshots.isEmpty()) {
        return metadata
    }
    val sourceModels = sourceMetadataSnapshots
        .sortedBy { path -> path.toString() }
        .flatMap { path -> LowcodeMetadataSnapshots.decode(path.readText()).metadata.models }
    val ownedSourceModels = sourceModels.filter { model ->
        model.entitySourceContributorId() == contributor.id
    }
    require(ownedSourceModels.isNotEmpty()) {
        "外部元数据快照未提供当前 contributor 的实体源码: ${contributor.id}"
    }
    return metadata.copy(
        models = mergeCompilationModelCatalog(listOf(metadata.models, sourceModels)),
    )
}

internal fun mergeCompilationMetadata(catalogs: List<LowcodeMetadata>): LowcodeMetadata = LowcodeMetadata(
    models = mergeCompilationModelCatalog(catalogs.map(LowcodeMetadata::models)),
    dtoDefinitions = catalogs.flatMap(LowcodeMetadata::dtoDefinitions)
        .mergeExactBy({ dto -> dto.dtoCode }, "DTO")
        .sortedBy { dto -> dto.dtoCode },
    routeBindings = catalogs.flatMap(LowcodeMetadata::routeBindings)
        .mergeExactBy({ binding -> binding.routeCode }, "路由绑定")
        .sortedBy { binding -> binding.routeCode },
    contracts = catalogs.flatMap(LowcodeMetadata::contracts)
        .mergeExactBy({ contract -> contract.contractCode }, "业务契约")
        .sortedBy { contract -> contract.contractCode },
    conventionFiles = catalogs.flatMap(LowcodeMetadata::conventionFiles)
        .mergeExactBy(
            { file -> Triple(file.contributorId, file.packageName, file.kind to file.fileCode) },
            "约定文件",
        )
        .sortedWith(
            compareBy(
                { file -> file.contributorId },
                { file -> file.packageName },
                { file -> file.kind },
                { file -> file.fileCode },
            ),
        ),
    features = catalogs.flatMap(LowcodeMetadata::features)
        .mergeExactBy({ feature -> feature.contributorId to feature.featureCode }, "功能")
        .sortedWith(compareBy({ feature -> feature.contributorId }, { feature -> feature.featureCode })),
    dictionaries = catalogs.flatMap(LowcodeMetadata::dictionaries)
        .mergeExactBy({ dictionary -> dictionary.dictionaryCode }, "字典")
        .sortedBy { dictionary -> dictionary.dictionaryCode },
    constantGroups = catalogs.flatMap(LowcodeMetadata::constantGroups)
        .mergeExactBy({ group -> group.groupCode }, "常量组")
        .sortedBy { group -> group.groupCode },
    functions = catalogs.flatMap(LowcodeMetadata::functions)
        .mergeExactBy({ function -> function.functionCode }, "函数")
        .sortedBy { function -> function.functionCode },
)

internal fun mergeCompilationModelCatalog(
    catalogs: List<List<LowcodeModelMeta>>,
): List<LowcodeModelMeta> = catalogs
    .flatten()
    .groupBy { model -> model.modelCode }
    .map { (modelCode, candidates) ->
        mergeCompilationModel(modelCode, candidates)
    }
    .sortedBy { model -> model.modelCode }

private fun mergeCompilationModel(
    modelCode: String,
    candidates: List<LowcodeModelMeta>,
): LowcodeModelMeta {
    val shells = candidates.map { model ->
        model.copy(
            dtoDefinitions = emptyList(),
            fields = emptyList(),
            queries = emptyList(),
            relations = emptyList(),
        )
    }.distinct()
    require(shells.size == 1) {
        "模型源快照存在冲突: $modelCode"
    }
    val dtoDefinitions = candidates
        .flatMap { model -> model.dtoDefinitions }
        .mergeExactBy({ dto -> dto.dtoCode }, "$modelCode DTO")
    val fields = candidates
        .flatMap { model -> model.fields }
        .mergeExactBy({ field -> field.id }, "$modelCode 字段")
        .sortedWith(compareBy({ field -> field.orderNo }, { field -> field.id }))
    val queries = candidates
        .flatMap { model -> model.queries }
        .groupBy { query -> query.id }
        .map { (queryId, queryCandidates) ->
            val queryShells = queryCandidates.map { query -> query.copy(items = emptyList()) }.distinct()
            require(queryShells.size == 1) {
                "模型 $modelCode 的查询快照存在冲突: $queryId"
            }
            queryShells.single().copy(
                items = queryCandidates
                    .flatMap { query -> query.items }
                    .mergeExactBy({ item -> item.id }, "$modelCode 查询条件")
                    .sortedWith(compareBy({ item -> item.orderNo }, { item -> item.id })),
            )
        }
        .sortedWith(compareBy({ query -> query.orderNo }, { query -> query.id }))
    val relations = candidates
        .flatMap { model -> model.relations }
        .mergeExactBy({ relation -> relation.id }, "$modelCode 关系")
        .sortedWith(compareBy({ relation -> relation.orderNo }, { relation -> relation.id }))
    return shells.single().copy(
        dtoDefinitions = dtoDefinitions,
        fields = fields,
        queries = queries,
        relations = relations,
    )
}

private fun <T, K> List<T>.mergeExactBy(
    key: (T) -> K,
    description: String,
): List<T> = groupBy(key).map { (value, candidates) ->
    require(candidates.distinct().size == 1) {
        "$description 快照存在冲突: $value"
    }
    candidates.first()
}

private fun readContributor(path: Path): MetadataContributor =
    MetadataContributors.read(path.toUri().toURL())

private data class ContributorIndex(
    val formatVersion: Int = CONTRIBUTOR_INDEX_FORMAT_VERSION,
    val contributors: Map<String, String>,
) {
    init {
        require(formatVersion == CONTRIBUTOR_INDEX_FORMAT_VERSION) {
            "不支持的 contributor index 版本: $formatVersion"
        }
        require(contributors.keys.none(String::isBlank)) { "contributor index ID 不能为空" }
        require(contributors.values.none(String::isBlank)) { "contributor index 模块路径不能为空" }
    }
}

private data class ContributorSource(
    val root: Path,
    val manifest: MetadataContributor,
) {
    val migrationDirectory: Path = root.resolve(CONTRIBUTOR_MIGRATION_DIRECTORY)
}

private data class ContributorInput(
    val manifest: MetadataContributor,
    val source: ContributorSource? = null,
    val published: PublishedContributorArtifact? = null,
) {
    init {
        require((source == null) != (published == null)) {
            "contributor ${manifest.id} 必须且只能来自源码或中央制品"
        }
    }
}

private data class ContributorClosure(
    val current: MetadataContributor,
    val orderedInputs: List<ContributorInput>,
) {
    val ordered: List<MetadataContributor> = orderedInputs.map(ContributorInput::manifest)
    val ids: Set<String> = ordered.mapTo(linkedSetOf(), MetadataContributor::id)
    val publishedArtifacts: List<PublishedContributorArtifact> =
        orderedInputs.mapNotNull(ContributorInput::published)
}

private fun contributorClosure(
    currentContributorManifest: Path,
    currentContributorMigrationDirectory: Path?,
    contributorIndex: Path,
    contributorClasspath: Classpath,
): ContributorClosure {
    val manifestPath = currentContributorManifest.toAbsolutePath().normalize()
    val currentRoot = contributorRoot(manifestPath)
    if (currentContributorMigrationDirectory != null) {
        val expectedMigrationDirectory = currentRoot.resolve(CONTRIBUTOR_MIGRATION_DIRECTORY).normalize()
        require(currentContributorMigrationDirectory.toAbsolutePath().normalize() == expectedMigrationDirectory) {
            "当前 contributor migration 目录必须是 $expectedMigrationDirectory"
        }
    }
    val current = readContributorSource(currentRoot)
    val indexPath = contributorIndex.toAbsolutePath().normalize()
    require(indexPath.exists()) { "缺少 contributor index: $indexPath" }
    require(indexPath.fileName.toString() == CONTRIBUTOR_INDEX_FILE_NAME) {
        "contributor index 必须命名为 $CONTRIBUTOR_INDEX_FILE_NAME: $indexPath"
    }
    val indexDirectory = requireNotNull(indexPath.parent) { "contributor index 缺少父目录: $indexPath" }
    require(indexDirectory.fileName.toString() == CONTRIBUTOR_INDEX_DIRECTORY) {
        "contributor index 必须位于 $CONTRIBUTOR_INDEX_DIRECTORY/: $indexPath"
    }
    val repositoryRoot = requireNotNull(indexDirectory.parent) {
        "contributor index 无法解析仓库根目录: $indexPath"
    }.normalize()
    val index = configurationObjectMapper.readValue(indexPath.toFile(), ContributorIndex::class.java)
    index.contributors[current.manifest.id]?.let { relativePath ->
        val indexedCurrentRoot = resolveContributorRoot(repositoryRoot, current.manifest.id, relativePath)
        require(indexedCurrentRoot == currentRoot) {
            "contributor index 中 ${current.manifest.id} 指向 $indexedCurrentRoot，当前模块是 $currentRoot"
        }
    }

    val publishedById = readPublishedContributorArtifacts(contributorClasspath, repositoryRoot)
    val conflicts = index.contributors.keys.intersect(publishedById.keys)
    require(conflicts.isEmpty()) {
        "contributor 同时来自源码和中央制品: ${conflicts.sorted().joinToString()}"
    }
    val inputsById = linkedMapOf(
        current.manifest.id to ContributorInput(manifest = current.manifest, source = current),
    )
    fun visit(id: String) {
        if (id in inputsById) {
            return
        }
        val input = index.contributors[id]?.let { relativePath ->
            val root = resolveContributorRoot(repositoryRoot, id, relativePath)
            val source = readContributorSource(root)
            require(source.manifest.id == id) {
                "contributor index 的 $id 指向 manifest ${source.manifest.id}: $root"
            }
            ContributorInput(manifest = source.manifest, source = source)
        } ?: publishedById[id]?.let { published ->
            ContributorInput(manifest = published.contributor, published = published)
        } ?: error("contributor ${current.manifest.id} 的依赖 $id 既不在 $indexPath，也不在中央制品 classpath")
        inputsById[id] = input
        input.manifest.requires.forEach(::visit)
    }
    current.manifest.requires.forEach(::visit)
    val ordered = MetadataContributors.resolve(inputsById.values.map(ContributorInput::manifest))
    return ContributorClosure(current.manifest, ordered.map { contributor -> inputsById.getValue(contributor.id) })
}

private fun contributorRoot(manifestPath: Path): Path {
    val suffix = Paths.get(CONTRIBUTOR_MANIFEST)
    require(manifestPath.endsWith(suffix)) {
        "contributor manifest 必须位于 $CONTRIBUTOR_MANIFEST: $manifestPath"
    }
    return (0 until suffix.nameCount).fold(manifestPath) { path, _ ->
        requireNotNull(path.parent) { "无法从 manifest 解析 contributor root: $manifestPath" }
    }
}

private fun readContributorSource(root: Path): ContributorSource {
    val manifestPath = root.resolve(CONTRIBUTOR_MANIFEST)
    require(manifestPath.exists()) { "contributor root 缺少 manifest: $manifestPath" }
    val source = ContributorSource(root, readContributor(manifestPath))
    require(source.migrationDirectory.isDirectory()) {
        "contributor root 缺少自治元数据迁移目录: ${source.migrationDirectory}"
    }
    return source
}

private fun resolveContributorRoot(repositoryRoot: Path, id: String, relativePath: String): Path {
    val path = Paths.get(relativePath)
    require(!path.isAbsolute) { "contributor index 的 $id 必须使用仓库相对路径: $relativePath" }
    val root = repositoryRoot.resolve(path).normalize()
    require(root.startsWith(repositoryRoot)) {
        "contributor index 的 $id 越出仓库根目录: $relativePath"
    }
    return root
}

private fun migrateMetadata(
    dataSource: PGSimpleDataSource,
    schema: String,
    platformMigrationDirectory: Path,
    contributors: ContributorClosure,
    publishedMigrations: Map<String, Path>,
) {
    val platformLocation = "filesystem:${platformMigrationDirectory.toAbsolutePath().normalize()}"
    dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT pg_advisory_lock(?)").use { statement ->
            statement.setLong(1, LOWCODE_MIGRATION_LOCK_ID)
            statement.execute()
        }
        try {
            migrateLocations(
                dataSource = dataSource,
                schema = schema,
                location = platformLocation,
                historyTable = CODE_STUDIO_CORE_HISTORY_TABLE,
                placeholders = mapOf("studioSchema" to schema),
            )
            registerContributors(connection, schema, contributors.ordered)
            contributors.orderedInputs.forEach { input ->
                val migrationDirectory = input.source?.migrationDirectory
                    ?: publishedMigrations.getValue(input.manifest.id)
                migrateLocations(
                    dataSource = dataSource,
                    schema = schema,
                    location = "filesystem:${migrationDirectory.toAbsolutePath().normalize()}",
                    historyTable = CODE_STUDIO_METADATA_HISTORY_TABLE,
                    placeholders = mapOf(
                        "studioSchema" to schema,
                        "contributorId" to input.manifest.id,
                    ),
                    tolerateOtherContributorMigrations = true,
                )
            }
        } finally {
            connection.prepareStatement("SELECT pg_advisory_unlock(?)").use { statement ->
                statement.setLong(1, LOWCODE_MIGRATION_LOCK_ID)
                statement.execute()
            }
        }
    }
}

private fun registerContributors(
    connection: Connection,
    schema: String,
    contributors: List<MetadataContributor>,
) {
    val sql = """
        INSERT INTO $schema.metadata_contributor (id, format_version, migration_location)
        VALUES (?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET
            format_version = EXCLUDED.format_version,
            migration_location = EXCLUDED.migration_location
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        contributors.forEach { contributor ->
            statement.setString(1, contributor.id)
            statement.setInt(2, contributor.formatVersion)
            statement.setString(3, contributor.migrationLocation)
            statement.addBatch()
        }
        statement.executeBatch()
    }
}

private fun migrateLocations(
    dataSource: PGSimpleDataSource,
    schema: String,
    location: String,
    historyTable: String,
    placeholders: Map<String, String>,
    tolerateOtherContributorMigrations: Boolean = false,
) {
    val configuration = Flyway.configure()
        .dataSource(dataSource)
        .schemas(schema)
        .defaultSchema(schema)
        .locations(location)
        .table(historyTable)
        .placeholders(placeholders)
        .baselineOnMigrate(true)
        .baselineVersion("0")
        .outOfOrder(true)
        .validateOnMigrate(true)
        .validateMigrationNaming(true)
        .failOnMissingLocations(true)
        .cleanDisabled(true)
    if (tolerateOtherContributorMigrations) {
        configuration.ignoreMigrationPatterns("*:missing", "*:future")
    }
    configuration.load().migrate()
}
private const val CODE_STUDIO_CORE_HISTORY_TABLE = "code_studio_core_history"
private const val CODE_STUDIO_METADATA_HISTORY_TABLE = "code_studio_metadata_history"

internal fun databaseConfig(
    environment: Map<String, String> = System.getenv(),
    developmentDatabaseConfig: Path? = null,
): LowcodeMetadataDatabaseConfig {
    val localConfig = developmentDatabaseConfig?.let { path ->
        requireNotNull(YamlConfig(path.toString())) {
            "无法读取低代码开发数据源配置: $path"
        }
    }
    val jdbcUrl = databaseValue(environment, localConfig, "DB_JDBC_URL", "url")
    val username = databaseValue(environment, localConfig, "DB_USERNAME", "username")
    val password = databaseValue(environment, localConfig, "DB_PASSWORD", "password")
    return LowcodeMetadataDatabaseConfig(
        jdbcUrl = requireNotNull(jdbcUrl) { "低代码源码生成需要数据库地址: DB_JDBC_URL" },
        username = requireNotNull(username) { "低代码源码生成需要数据库用户名: DB_USERNAME" },
        password = requireNotNull(password) { "低代码源码生成需要数据库密码: DB_PASSWORD" },
        schema = environment["DB_SCHEMA"]?.trim()?.takeIf(String::isNotEmpty)
            ?: localConfig?.valueOrNull("database.schema", environment)
            ?: DEFAULT_STUDIO_SCHEMA,
    )
}

private fun databaseValue(
    environment: Map<String, String>,
    config: io.ktor.server.config.ApplicationConfig?,
    environmentName: String,
    property: String,
): String? = environment[environmentName]
    ?.trim()
    ?.takeIf(String::isNotEmpty)
    ?: config?.valueOrNull("database.$property", environment)

private fun io.ktor.server.config.ApplicationConfig.valueOrNull(
    path: String,
    environment: Map<String, String>,
): String? {
    val value = propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty) ?: return null
    val reference = Regex("""\$\{([A-Z][A-Z0-9_]*)}""").matchEntire(value) ?: return value
    return environment[reference.groupValues[1]]?.trim()?.takeIf(String::isNotEmpty)
}

private fun String?.requiredStudioSchema(): String = requireNotNull(this) {
    "Studio metadata schema 未配置"
}

internal data class AutoDdlTargetDatabaseConfig(
    val database: LowcodeMetadataDatabaseConfig,
    val schema: String,
)

/** 解析 AutoDDL 要校验的宿主数据库，禁止隐式回落到 Studio 控制面。 */
internal fun autoDdlTargetDatabaseConfig(
    environment: Map<String, String> = System.getenv(),
    developmentDatabaseConfig: Path? = null,
): AutoDdlTargetDatabaseConfig {
    val schema = environment["DB_SCHEMA"]
        ?.trim()
        ?.takeIf(String::isNotEmpty)
        ?: "public"
    require(schema.matches(DATABASE_SCHEMA_PATTERN)) {
        "AutoDDL 目标 Schema 不合法: $schema"
    }
    return AutoDdlTargetDatabaseConfig(
        database = databaseConfig(environment, developmentDatabaseConfig).copy(schema = null),
        schema = schema,
    )
}

internal fun LowcodeMetadataDatabaseConfig.toDataSource(): PGSimpleDataSource {
    require(jdbcUrl.startsWith("jdbc:postgresql:")) {
        "Studio 控制面需要 PostgreSQL；SQLite 增量生成请使用 generateCodeStudioSqliteMigration 和 sqliteSchemaSnapshot"
    }
    schema?.let(::createMetadataSchema)
    return PGSimpleDataSource().apply {
        setURL(jdbcUrl)
        user = username
        password = this@toDataSource.password
        currentSchema = schema
    }
}

private fun LowcodeMetadataDatabaseConfig.createMetadataSchema(schema: String) {
    val dataSource = PGSimpleDataSource().apply {
        setURL(jdbcUrl)
        user = username
        password = this@createMetadataSchema.password
    }
    dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT pg_advisory_lock(?)").use { statement ->
            statement.setLong(1, LOWCODE_MIGRATION_LOCK_ID)
            statement.execute()
        }
        try {
            connection.createStatement().use { statement ->
                statement.execute("CREATE SCHEMA IF NOT EXISTS $schema")
            }
        } finally {
            connection.prepareStatement("SELECT pg_advisory_unlock(?)").use { statement ->
                statement.setLong(1, LOWCODE_MIGRATION_LOCK_ID)
                statement.execute()
            }
        }
    }
}

private fun LowcodeGeneratedFile.writeGeneratedSource(sourceRoot: Path) {
    require(extensionName == "kt") {
        "生成源码任务不支持文件类型: $relativePath"
    }
    val packagePath = packageName.replace('.', '/')
    val outputFile = sourceRoot.resolve(packagePath).resolve("$fileName.$extensionName")
    outputFile.createParentDirectories()
    outputFile.writeText(content)
}

@OptIn(ExperimentalPathApi::class)
private fun readEditableScaffolds(sourceRoot: Path): List<LowcodeGeneratedFile> {
    if (!sourceRoot.exists()) {
        return emptyList()
    }
    return sourceRoot.walk()
        .filter { path -> path.toFile().isFile && path.fileName.toString().endsWith(".kt") }
        .sortedBy { path -> path.relativeTo(sourceRoot).toString() }
        .map { path ->
            val content = path.readText()
            val packageName = requireNotNull(PACKAGE_DECLARATION.find(content)?.groupValues?.get(1)) {
                "可编辑脚手架缺少 package 声明: $path"
            }
            val kind = when {
                content.controllerSignature().isNotEmpty() -> LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD
                content.serviceImplementationSignature().isNotEmpty() ->
                    LowcodeGeneratedFileKind.SERVICE_IMPLEMENTATION_SCAFFOLD
                content.conventionFileSignature().isNotEmpty() ->
                    LowcodeGeneratedFileKind.CONVENTION_FILE_SCAFFOLD
                else -> error("无法识别可编辑脚手架: $path")
            }
            LowcodeGeneratedFile(
                packageName = packageName,
                fileName = path.fileName.toString().removeSuffix(".kt"),
                relativePath = path.relativeTo(sourceRoot).toString(),
                content = content,
                kind = kind,
            )
        }
        .toList()
}

@OptIn(ExperimentalPathApi::class)
private fun copyGeneratedSources(sourceDirectory: Path, targetDirectory: Path) {
    targetDirectory.deleteRecursively()
    if (!sourceDirectory.exists()) {
        return
    }
    sourceDirectory.walk()
        .filter { path -> path.toFile().isFile }
        .sortedBy { path -> path.relativeTo(sourceDirectory).toString() }
        .forEach { source ->
            val target = targetDirectory.resolve(source.relativeTo(sourceDirectory))
            target.createParentDirectories()
            source.toFile().copyTo(target.toFile())
        }
}

private fun validateMaterializedSources(
    sourceRoot: Path,
    expected: List<LowcodeGeneratedFile>,
): Set<Path> {
    val expectedByPath = expected.associateBy { file -> file.sourcePath(sourceRoot) }
    val missing = expectedByPath.keys.filterNot(Path::exists)
    check(missing.isEmpty()) {
        "缺少可编辑的低代码脚手架，请运行 codeStudioSync：" +
            missing.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val stale = materializedLowcodeSourceFiles(sourceRoot)
        .filterNot(expectedByPath::containsKey)
        .toList()
    check(stale.isEmpty()) {
        "存在已失效的生成源码，请运行 codeStudioSync：" +
            stale.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val handwrittenControllerCollisions = expectedByPath.mapNotNull { (path, file) ->
        val generatesController = file.kind == LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD ||
            file.kind == LowcodeGeneratedFileKind.CONTRACT_CONTROLLER
        if (!generatesController || !path.exists()) {
            return@mapNotNull null
        }
        path.takeIf(Path::isHandwrittenLowcodeController)
    }
    check(handwrittenControllerCollisions.isEmpty()) {
        "元数据将生成同名 Controller，请先迁移或重命名人工文件：" +
            handwrittenControllerCollisions.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val controllerSignatureMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        controllerSignatureMismatch(path, file)
    }
    check(controllerSignatureMismatches.isEmpty()) {
        "Controller 元数据签名已变更，请运行 codeStudioSync 并人工合并：\n" +
            controllerSignatureMismatches.joinToString("\n")
    }
    val controllerScaffoldMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        val mismatches = LowcodeFeatureControllerSourceGenerator.editableControllerScaffoldMismatches(
            actualContent = path.readText(),
            expectedContent = file.content,
        )
        mismatches.takeIf(List<String>::isNotEmpty)?.let { values ->
            "$path\n${values.joinToString("\n") { value -> "- $value" }}"
        }
    }
    check(controllerScaffoldMismatches.isEmpty()) {
        "Controller 脚手架结构已被破坏，请保留 CRUD 主干：\n" +
            controllerScaffoldMismatches.joinToString("\n")
    }
    val serviceSignatureMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.SERVICE_IMPLEMENTATION_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        val expectedSignature = file.content.serviceImplementationSignature()
        val actualSignature = path.readText().serviceImplementationSignature()
        path.takeIf { actualSignature != expectedSignature }
    }
    check(serviceSignatureMismatches.isEmpty()) {
        "Service 实现元数据签名已变更，请运行 codeStudioSync 并人工合并：" +
            serviceSignatureMismatches.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val conventionFileSignatureMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.CONVENTION_FILE_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        val expectedSignature = file.content.conventionFileSignature()
        val actualSignature = path.readText().conventionFileSignature()
        path.takeIf { actualSignature != expectedSignature }
    }
    check(conventionFileSignatureMismatches.isEmpty()) {
        "约定文件元数据签名已变更，请人工合并后更新签名，或删除文件后重新生成：" +
            conventionFileSignatureMismatches.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    return expectedByPath.keys
}

private fun synchronizeMaterializedSources(
    sourceRoot: Path,
    expected: List<LowcodeGeneratedFile>,
): Set<Path> {
    val expectedByPath = expected.associateBy { file -> file.sourcePath(sourceRoot) }
    val stale = materializedLowcodeSourceFiles(sourceRoot)
        .filterNot(expectedByPath::containsKey)
        .toList()
    val staleEditableControllers = stale.filter(Path::isEditableLowcodeController)
    check(staleEditableControllers.isEmpty()) {
        "存在已失效但可能含人工修改的低代码 Controller，请人工确认后删除：" +
            staleEditableControllers.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val staleGeneratedServiceImplementations = stale.filter { path ->
        path.isEditableLowcodeServiceImplementation() && path.hasStudioGeneratedMarker()
    }
    check(staleGeneratedServiceImplementations.isEmpty()) {
        "存在已失效但可能含人工修改的低代码 Service 实现，请人工迁移到新包或确认后删除：" +
            staleGeneratedServiceImplementations.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val staleConventionFiles = stale.filter(Path::isEditableConventionFile)
    check(staleConventionFiles.isEmpty()) {
        "存在已失效但可能含人工修改的约定文件，请人工确认后删除：" +
            staleConventionFiles.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val handwrittenControllerCollisions = expectedByPath.mapNotNull { (path, file) ->
        val generatesController = file.kind == LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD ||
            file.kind == LowcodeGeneratedFileKind.CONTRACT_CONTROLLER
        if (!generatesController || !path.exists()) {
            return@mapNotNull null
        }
        path.takeIf(Path::isHandwrittenLowcodeController)
    }
    check(handwrittenControllerCollisions.isEmpty()) {
        "低代码元数据将生成同名 Controller，请先迁移或重命名人工文件：" +
            handwrittenControllerCollisions.sorted().joinToString(separator = "\n", prefix = "\n")
    }
    val controllerSignatureMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        controllerSignatureMismatch(path, file)
    }
    check(controllerSignatureMismatches.isEmpty()) {
        "低代码 Controller 元数据签名已变更，请人工合并后更新签名，或删除文件后重新生成：\n" +
            controllerSignatureMismatches.joinToString("\n")
    }
    val controllerScaffoldMismatches = expectedByPath.mapNotNull { (path, file) ->
        if (file.kind != LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD || !path.exists()) {
            return@mapNotNull null
        }
        val mismatches = LowcodeFeatureControllerSourceGenerator.editableControllerScaffoldMismatches(
            actualContent = path.readText(),
            expectedContent = file.content,
        )
        mismatches.takeIf(List<String>::isNotEmpty)?.let { values ->
            "$path\n${values.joinToString("\n") { value -> "- $value" }}"
        }
    }
    check(controllerScaffoldMismatches.isEmpty()) {
        "低代码 Controller 脚手架结构已被破坏，请保留 CRUD 主干：\n" +
            controllerScaffoldMismatches.joinToString("\n")
    }
    expectedByPath.forEach { (path, file) ->
        if (file.kind == LowcodeGeneratedFileKind.SERVICE_IMPLEMENTATION_SCAFFOLD && path.exists()) {
            synchronizeServiceImplementationSignature(path, file)
        }
    }
    expectedByPath.forEach { (path, file) ->
        if (file.kind == LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD && path.exists()) {
            val content = path.readText()
            if (!path.hasStudioGeneratedMarker()) {
                path.writeText(generatedByStudio(content))
            }
            return@forEach
        }
        if (file.kind == LowcodeGeneratedFileKind.SERVICE_IMPLEMENTATION_SCAFFOLD && path.exists()) {
            return@forEach
        }
        if (file.kind == LowcodeGeneratedFileKind.CONVENTION_FILE_SCAFFOLD && path.exists()) {
            return@forEach
        }
        path.createParentDirectories()
        path.writeText(file.content)
    }
    return expectedByPath.keys
}

private fun materializedLowcodeSourceFiles(sourceRoot: Path): Sequence<Path> =
    editableLowcodeSourceFiles(sourceRoot) +
        legacyFeatureControllerScaffoldFiles(sourceRoot)

private fun controllerSignatureMismatch(path: Path, expected: LowcodeGeneratedFile): String? {
    val expectedSignature = expected.content.controllerSignature()
    val actualSignature = path.readText().controllerSignature()
    if (actualSignature == expectedSignature) {
        return null
    }
    return "$path\n当前签名：$actualSignature\n期望签名：$expectedSignature"
}

private fun String.controllerSignature(): String = lineSequence()
    .take(GENERATED_MARKER_LINE_LIMIT)
    .firstOrNull { line -> line.startsWith(LowcodeFeatureControllerSourceGenerator.CONTROLLER_SIGNATURE_PREFIX) }
    .orEmpty()

private fun synchronizeServiceImplementationSignature(path: Path, expected: LowcodeGeneratedFile) {
    val expectedSignature = expected.content.serviceImplementationSignature()
    val content = path.readText()
    val actualSignature = content.serviceImplementationSignature()
    check(actualSignature.isEmpty() || actualSignature == expectedSignature) {
        "低代码 Service 实现元数据签名已变更，请人工合并后更新签名，或删除文件后重新生成：$path"
    }
    if (actualSignature.isEmpty()) {
        path.writeText("$expectedSignature\n$content")
    }
}

private fun String.serviceImplementationSignature(): String = lineSequence()
    .take(GENERATED_MARKER_LINE_LIMIT)
    .firstOrNull { line ->
        line.startsWith(LowcodeFeatureServiceSourceGenerator.SERVICE_IMPLEMENTATION_SIGNATURE_PREFIX)
    }
    .orEmpty()

private fun String.conventionFileSignature(): String = lineSequence()
    .take(GENERATED_MARKER_LINE_LIMIT)
    .firstOrNull { line -> line.startsWith(ConventionFileSourceGenerator.SIGNATURE_PREFIX) }
    .orEmpty()

private fun Path.hasStudioGeneratedMarker(): Boolean =
    readText().lineSequence().take(GENERATED_MARKER_LINE_LIMIT).any { line ->
        STUDIO_GENERATED_MARKER in line
    }

private fun editableLowcodeSourceFiles(sourceRoot: Path): Sequence<Path> {
    if (!sourceRoot.exists()) {
        return emptySequence()
    }
    return sourceRoot.toFile().walkTopDown()
        .filter { file -> file.isFile && file.extension == "kt" }
        .map { file -> file.toPath() }
        .filter { path ->
            path.isEditableLowcodeController() ||
                path.isEditableLowcodeServiceImplementation() ||
                path.isEditableConventionFile()
        }
}

private fun legacyFeatureControllerScaffoldFiles(sourceRoot: Path): Sequence<Path> {
    if (!sourceRoot.exists()) {
        return emptySequence()
    }
    return sourceRoot.toFile().walkTopDown()
        .filter { file -> file.isFile && file.extension == "kt" }
        .map { file -> file.toPath() }
        .filter(Path::isLegacyFeatureControllerScaffold)
}

private fun Path.isLegacyFeatureControllerScaffold(): Boolean =
    exists() && readText().let { source ->
        LEGACY_CONTROLLER_EMPTY_INSTALL in source ||
            LEGACY_CONTROLLER_GET_EXAMPLE in source && LEGACY_CONTROLLER_POST_EXAMPLE in source
    }

private fun Path.isEditableLowcodeController(): Boolean =
    readText().controllerSignature().isNotEmpty()

private fun Path.isHandwrittenLowcodeController(): Boolean =
    fileName.toString().endsWith("Controller.kt") &&
        relativeToParentGeneratedDirectory().getOrNull(1) == "controller" &&
        !hasStudioGeneratedMarker() &&
        !isLegacyFeatureControllerScaffold()

private fun Path.isEditableLowcodeServiceImplementation(): Boolean =
    readText().serviceImplementationSignature().isNotEmpty()

private fun Path.isEditableConventionFile(): Boolean =
    readText().conventionFileSignature().isNotEmpty()

private fun Path.relativeToParentGeneratedDirectory(): List<String> {
    val segments = map(Path::toString)
    val generatedIndex = segments.indexOf("generated")
    return if (generatedIndex < 0) emptyList() else segments.drop(generatedIndex)
}

private fun LowcodeGeneratedFile.sourcePath(sourceRoot: Path): Path =
    sourceRoot.resolve(packageName.replace('.', '/')).resolve("$fileName.$extensionName")

private fun LowcodeGeneratedFile.isEditableScaffold(): Boolean =
    kind == LowcodeGeneratedFileKind.CONTROLLER_SCAFFOLD ||
        kind == LowcodeGeneratedFileKind.SERVICE_IMPLEMENTATION_SCAFFOLD ||
        kind == LowcodeGeneratedFileKind.CONVENTION_FILE_SCAFFOLD

private fun LowcodeGeneratedFile.isCompiledSource(): Boolean =
    extensionName == "kt" && !isEditableScaffold()

private const val LEGACY_CONTROLLER_EMPTY_INSTALL = "override fun install(route: Route) = Unit"
private const val LEGACY_CONTROLLER_GET_EXAMPLE = "GET 示例（需导入 get、respond）"
private const val LEGACY_CONTROLLER_POST_EXAMPLE = "POST 示例（需导入 post、receive、respond）"
private const val GENERATED_MARKER_LINE_LIMIT = 5
private const val LOWCODE_MIGRATION_LOCK_ID = 6_592_470_708_894_310_258L
private const val DEFAULT_STUDIO_SCHEMA = "code_studio"
private const val CONTRIBUTOR_MANIFEST = "src/main/resources/META-INF/code-studio/contributor.json"
private const val CONTRIBUTOR_MIGRATION_DIRECTORY = "src/main/lowcode-metadata/db/studio/migration"
private const val CONTRIBUTOR_INDEX_DIRECTORY = ".code-studio"
private const val CONTRIBUTOR_INDEX_FILE_NAME = "contributors.json"
private const val CONTRIBUTOR_INDEX_FORMAT_VERSION = 1
private const val RUNTIME_CONTRACT_MIGRATION_PREFIX = "R__lowcode_runtime_contract_"
private val DATABASE_SCHEMA_PATTERN = Regex("[A-Za-z_][A-Za-z0-9_]*")
private val PACKAGE_DECLARATION = Regex("(?m)^package\\s+([A-Za-z_][A-Za-z0-9_.]*)\\s*$")
private val configurationObjectMapper = jacksonObjectMapper()
