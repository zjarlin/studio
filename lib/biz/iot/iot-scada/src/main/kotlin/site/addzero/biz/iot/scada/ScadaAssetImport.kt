package site.addzero.biz.iot.scada

import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.studio.scada.runtime.ScadaEvaluator

/** 引入计划使用共享语法分析；授权、修订和原子提交仍由项目资产存储控制。 */
@Single
class ScadaAssetImport(private val store: ScadaAssetStore, private val evaluator: ScadaEvaluator) {
    private val permits = Semaphore(2)

    suspend fun preview(projectId: String, input: ScadaImportInput): ScadaImportPreview = permits.withPermit {
        val snapshot = store.importSnapshot(projectId, input)
        val plan = plan(snapshot, input)
        preview(snapshot, plan)
    }

    suspend fun apply(projectId: String, input: ScadaImportInput): ScadaImportResult = permits.withPermit {
        if (input.expectedRevision == null || input.sourceRevision == null) {
            throw ValidationException("请先预览引入计划")
        }
        val snapshot = store.importSnapshot(projectId, input)
        requireImportRevision(input.expectedRevision, snapshot.target.revision)
        requireImportRevision(input.sourceRevision, snapshot.source.revision)
        val plan = plan(snapshot, input)
        if (plan.conflicts.isNotEmpty() || plan.assets.isEmpty()) {
            throw BusinessException(409, "引入计划存在冲突或没有新增资产，请重新预览")
        }
        val state = store.importAssets(projectId, input.sourceProjectId, snapshot, plan)
        ScadaImportResult(state, preview(snapshot, plan))
    }

    private suspend fun plan(snapshot: ScadaImportSnapshot, input: ScadaImportInput): ScadaImportPlan {
        val data = mapOf("action" to "plan-import", "source" to snapshot.source, "target" to snapshot.target,
            "request" to input, "targetDevices" to snapshot.devices)
        val encoded = assemblyMapper.writeValueAsString(data)
        val output = evaluator.evaluate(encoded)
        return assemblyMapper.readValue(output, ScadaImportPlan::class.java)
    }

    private fun preview(snapshot: ScadaImportSnapshot, plan: ScadaImportPlan) = ScadaImportPreview(
        snapshot.source.revision, snapshot.target.revision, plan.accepted, plan.items, plan.conflicts,
        plan.bindings, plan.conflicts.isEmpty() && plan.assets.isNotEmpty(),
    )
}

data class ScadaImportInput(
    val sourceProjectId: String,
    val modules: List<String>,
    val reuseIds: List<String> = emptyList(),
    val bindings: List<ScadaImportBinding> = emptyList(),
    val sourceRevision: String? = null,
    val expectedRevision: String? = null,
)

data class ScadaImportBinding(
    val sourceDeviceId: String,
    val sourceKey: String,
    val deviceId: String,
    val key: String,
)

data class ScadaImportBindingView(
    val sourceDeviceId: String,
    val sourceKey: String,
    val deviceId: String,
    val key: String,
    val assets: List<String>,
)

data class ScadaImportItem(
    val id: String, val code: String, val name: String, val kind: String,
    val dependency: Boolean, val action: String, val reusable: Boolean, val targetId: String?,
)

data class ScadaImportConflict(val module: String, val key: String, val name: String, val reason: String)

data class ScadaImportPreview(
    val sourceRevision: String, val targetRevision: String, val accepted: Map<String, Int>,
    val items: List<ScadaImportItem>, val conflicts: List<ScadaImportConflict>,
    val bindings: List<ScadaImportBindingView>, val canImport: Boolean,
)

data class ScadaImportResult(val state: ScadaAssetState, val preview: ScadaImportPreview)

internal data class ScadaImportSnapshot(val source: ScadaAssetState, val target: ScadaAssetState, val devices: Set<String>)

internal data class ScadaImportPlan(
    val assets: List<ScadaAsset>, val items: List<ScadaImportItem>, val conflicts: List<ScadaImportConflict>,
    val bindings: List<ScadaImportBindingView>, val accepted: Map<String, Int>, val layout: Map<String, Any?>,
)

internal fun requireImportRevision(expected: String, actual: String) {
    if (expected != actual) {
        throw BusinessException(409, "来源或目标项目已变化，请保留选择并重新预览")
    }
}

/** 画面与大屏绑定按稳定身份映射，表达式与函数继续使用已校验的项目内标识。 */
@Suppress("UNCHECKED_CAST")
internal fun ScadaAsset.importContent(identities: Map<String, String>): Map<String, Any?> {
    if (kind == "CONTROL_LOGIC") {
        val sections = listOf("fbd", "sfc").associateWith { mode ->
            val section = content[mode] as? Map<String, Any?> ?: throw ValidationException("控制逻辑缺少逻辑图")
            val tags = section["tags"] as? List<Map<String, Any?>> ?: throw ValidationException("控制逻辑缺少输入声明")
            val remapped = tags.map { tag ->
                val variableId = tag["variableId"] as? String
                if (variableId == null) {
                    tag
                } else {
                    val targetId = identities[variableId] ?: throw ValidationException("控制逻辑变量未进入引入计划")
                    tag + ("variableId" to targetId)
                }
            }
            section + ("tags" to remapped)
        }
        return content + sections
    }
    if (kind == "DASHBOARD") {
        val widgets = content["widgets"] as? List<Map<String, Any?>> ?: return content
        val remapped = widgets.map { widget ->
            val binding = widget["binding"] as? Map<String, Any?>
            val variableId = binding?.get("variableId") as? String
            val mappedBinding = if (variableId == null) widget else {
                val targetId = identities[variableId] ?: throw ValidationException("大屏变量未进入引入计划")
                widget + ("binding" to (binding + ("variableId" to targetId)))
            }
            val sources = widget["sources"] as? List<Map<String, Any?>> ?: return@map mappedBinding
            val mappedSources = sources.map { source ->
                val sourceId = source["variableId"] as? String ?: throw ValidationException("大屏数据源缺少变量")
                val targetId = identities[sourceId] ?: throw ValidationException("大屏变量未进入引入计划")
                source + ("variableId" to targetId)
            }
            mappedBinding + ("sources" to mappedSources)
        }
        return content + ("widgets" to remapped)
    }
    val drawing = content["scadaDrawing"] as? Map<String, Any?> ?: return content
    val mapped = drawing.toMutableMap()
    for (key in listOf("nodes", "shapes")) {
        val objects = drawing[key] as? List<Map<String, Any?>> ?: continue
        mapped[key] = objects.map { node ->
            val binding = node["binding"] as? Map<String, Any?>
            val variableId = binding?.get("variableId") as? String
            if (variableId == null) {
                node
            } else {
                val targetId = identities[variableId] ?: throw ValidationException("画面变量未进入引入计划")
                node + ("binding" to (binding + ("variableId" to targetId)))
            }
        }
    }
    return content + ("scadaDrawing" to mapped)
}
