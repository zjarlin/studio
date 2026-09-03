package site.addzero.studio.metadata

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.frontend.compiler.FrontendSourceCompiler
import site.addzero.frontend.compiler.FrontendSourceWorkspace
import site.addzero.studio.contract.FrontendGenerationCommand
import site.addzero.studio.contract.FrontendGenerationResult
import java.nio.file.Path

internal class FrontendGenerationService(
    private val store: MetadataJdbcStore,
) {
    suspend fun generate(command: FrontendGenerationCommand): FrontendGenerationResult {
        if (command.modelCodes.isEmpty()) {
            badRequest("请至少选择一个模型")
        }
        val application = store.read { applicationDetail(command.applicationId) }
        val sourceDirectory = application.optionalText("frontendSourceDirectory")
            ?: badRequest("请先配置前端源码目录")
        val libraryIds = application.arrayOrEmpty("libraryIds", store.mapper).longItemsForGeneration()
        val compilations = store.compile { metadata ->
            val allowedFeatureIds = metadata.features
                .filter { feature -> feature.libraryId in libraryIds }
                .mapTo(hashSetOf()) { feature -> feature.featureId }
            val modelsByCode = metadata.models.associateBy { model -> model.modelCode }
            command.modelCodes.distinct().map { modelCode ->
                val model = modelsByCode[modelCode] ?: badRequest("模型不存在或已停用: $modelCode")
                if (model.routeConfig == null || model.status != 1) {
                    badRequest("模型未启用 CRUD 生成: ${model.modelCode}")
                }
                if (metadata.features.none { feature ->
                        feature.featureId in allowedFeatureIds && model.modelCode in feature.modelCodes
                    }
                ) {
                    badRequest("模型不属于当前应用选择的 Library: ${model.modelCode}")
                }
                FrontendSourceCompiler.compile(model, modelsByCode)
            }
        }
        val result = withContext(Dispatchers.IO) {
            FrontendSourceWorkspace(Path.of(sourceDirectory)).materialize(compilations)
        }
        return FrontendGenerationResult(result.createdFiles, result.skippedDirectories)
    }
}

private fun tools.jackson.databind.node.ArrayNode.longItemsForGeneration(): List<Long> = buildList {
    this@longItemsForGeneration.forEach { item ->
        if (!item.isIntegralNumber) {
            badRequest("应用库 ID 不合法")
        }
        add(item.asLong())
    }
}
