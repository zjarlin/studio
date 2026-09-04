package site.addzero.studio.metadata

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.frontend.compiler.FrontendMenuMigrationCompiler
import site.addzero.frontend.compiler.FrontendMenuMigrationWorkspace
import site.addzero.frontend.compiler.FrontendSourceCompiler
import site.addzero.frontend.compiler.FrontendSourceWorkspace
import site.addzero.studio.contract.FrontendGenerationCommand
import site.addzero.studio.contract.FrontendGenerationResult
import tools.jackson.databind.JsonNode
import java.nio.file.Path

internal class FrontendGenerationService(
    private val store: MetadataJdbcStore,
) {
    suspend fun generate(command: FrontendGenerationCommand): FrontendGenerationResult {
        if (command.modelCodes.isEmpty()) {
            badRequest("请至少选择一个模型")
        }
        val application = command.applicationId?.let { id -> store.read { applicationDetail(id) } }
        val sourceDirectory = resolveSourceDirectory(command, application)
        val libraryIds = application
            ?.arrayOrEmpty("libraryIds", store.mapper)
            ?.longItemsForGeneration()
        val (models, modelsByCode) = store.compile { metadata ->
            val allowedFeatureIds = libraryIds?.let { selectedLibraryIds ->
                metadata.features
                    .filter { feature -> feature.libraryId in selectedLibraryIds }
                    .mapTo(hashSetOf()) { feature -> feature.featureId }
            }
            val modelsByCode = metadata.models.associateBy { model -> model.modelCode }
            val selectedModels = command.modelCodes.distinct().map { modelCode ->
                val model = modelsByCode[modelCode] ?: badRequest("模型不存在或已停用: $modelCode")
                if (model.routeConfig == null || model.status != 1) {
                    badRequest("模型未启用 CRUD 生成: ${model.modelCode}")
                }
                if (allowedFeatureIds != null && metadata.features.none { feature ->
                        feature.featureId in allowedFeatureIds && model.modelCode in feature.modelCodes
                    }) {
                    badRequest("模型不属于当前应用选择的 Library: ${model.modelCode}")
                }
                model
            }
            selectedModels to modelsByCode
        }
        val compilations = models.map { model -> FrontendSourceCompiler.compile(model, modelsByCode) }
        val result = withContext(Dispatchers.IO) {
            FrontendSourceWorkspace(sourceDirectory).materialize(compilations)
        }
        val menuModels = models.filter { model -> model.routeConfig?.menu?.enabled == true }
        val menuMigration = application?.takeIf { menuModels.isNotEmpty() }?.let { app ->
            val directory = app.optionalText("backendMigrationDirectory")
                ?: badRequest("应用未配置后端 Flyway 迁移目录")
            val migration = requireNotNull(FrontendMenuMigrationCompiler.compile(menuModels))
            withContext(Dispatchers.IO) {
                FrontendMenuMigrationWorkspace(Path.of(directory)).materialize(migration)
            }
        }
        return FrontendGenerationResult(result.createdFiles, result.skippedDirectories, menuMigration)
    }
}

private fun resolveSourceDirectory(command: FrontendGenerationCommand, application: JsonNode?): Path {
    val value = command.sourceDirectory?.trim()?.takeIf(String::isNotEmpty)
        ?: application?.optionalText("frontendSourceDirectory")
        ?: badRequest("请填写前端源码目录")
    val path = runCatching { Path.of(value) }
        .getOrElse { badRequest("前端源码目录无效") }
    if (!path.isAbsolute) badRequest("前端源码目录必须是绝对路径")
    return path
}

private fun tools.jackson.databind.node.ArrayNode.longItemsForGeneration(): List<Long> = buildList {
    this@longItemsForGeneration.forEach { item ->
        if (!item.isIntegralNumber) {
            badRequest("应用库 ID 不合法")
        }
        add(item.asLong())
    }
}
