package site.addzero.studio.metadata

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
            val allowedModelCodes = allowedFeatureIds?.let { featureIds ->
                metadata.features
                    .filter { feature -> feature.featureId in featureIds }
                    .flatMapTo(hashSetOf()) { feature -> feature.modelCodes }
            }
            val modelsByCode = metadata.models.associateBy { model -> model.modelCode }
            val requestedModels = command.modelCodes.distinct().map { modelCode ->
                val model = modelsByCode[modelCode] ?: badRequest("模型不存在或已停用: $modelCode")
                if (model.routeConfig == null || model.status != 1) {
                    badRequest("模型未启用 CRUD 生成: ${model.modelCode}")
                }
                if (allowedModelCodes != null && model.modelCode !in allowedModelCodes) {
                    badRequest("模型不属于当前应用选择的 Library: ${model.modelCode}")
                }
                model
            }
            val selectedModels = requestedModels.withGenerationDependencies(modelsByCode)
            selectedModels to modelsByCode
        }
        val treeSourceModelCodes = models.mapNotNullTo(hashSetOf()) { model ->
            model.routeConfig?.treeTable?.treeModelCode
        }
        val compilations = models.map { model ->
            FrontendSourceCompiler.compile(
                model,
                modelsByCode,
                treeApiRequired = model.modelCode in treeSourceModelCodes,
            )
        }
        val result = withContext(Dispatchers.IO) {
            FrontendSourceWorkspace(sourceDirectory).materialize(compilations)
        }
        return FrontendGenerationResult(result.createdFiles, result.skippedDirectories)
    }
}

private fun List<site.addzero.platform.lowcode.generator.LowcodeModelMeta>.withGenerationDependencies(
    modelsByCode: Map<String, site.addzero.platform.lowcode.generator.LowcodeModelMeta>,
): List<site.addzero.platform.lowcode.generator.LowcodeModelMeta> {
    val result = associateByTo(linkedMapOf(), site.addzero.platform.lowcode.generator.LowcodeModelMeta::modelCode)
    forEach { model ->
        val sourceCode = model.routeConfig?.treeTable?.treeModelCode ?: return@forEach
        val source = modelsByCode[sourceCode] ?: return@forEach
        if (source.routeConfig != null) {
            result.putIfAbsent(source.modelCode, source)
        }
        model.routeConfig?.detailWorkspace?.tabs.orEmpty()
            .filter { tab -> tab.source == site.addzero.platform.lowcode.generator.LsiLowcodeDetailTabSource.MODEL_PAGE }
            .mapNotNull { tab -> tab.sourceModelCode }
            .mapNotNull(modelsByCode::get)
            .filter { sourceModel -> sourceModel.routeConfig != null }
            .forEach { sourceModel -> result.putIfAbsent(sourceModel.modelCode, sourceModel) }
    }
    return result.values.toList()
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
