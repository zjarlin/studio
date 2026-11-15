package site.addzero.biz.iot.scada

import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.studio.scada.runtime.ScadaEvaluator
import site.addzero.platform.core.AuthorizationException

/** 试算复用后台解释器和遥测读取，只返回结果，不提交资产、最新值或历史。 */
@Single
class ScadaAssetPreview(
    private val store: ScadaAssetStore,
    private val telemetry: TelemetryQueries,
    private val evaluator: ScadaEvaluator,
    /** 试算也要把接口变量的真实取值带进解释器，否则会永远报 MISSING。 */
    private val apiSampler: ScadaApiVariableSampler,
) {
    private val permits = Semaphore(2)

    /** 仅试算已保存修订，租户授权与遥测归属由宿主校验。 */
    suspend fun control(input: ScadaControlPreviewInput): ScadaPreviewView = permits.withPermit {
        val state = store.controlPreviewState(input)
        val definition = mapOf("resource" to state.resource, "assets" to state.assets, "mode" to input.mode)
        val planned = evaluator.evaluate(assemblyMapper.writeValueAsString(definition + ("action" to "control-devices")))
        val devices = assemblyMapper.readValue(planned, Array<String>::class.java).toSet()
        if (!state.devices.containsAll(devices)) {
            throw AuthorizationException("控制逻辑引用了当前租户外的设备")
        }
        val observations = devices.associateWith { telemetry.latest(AssemblyOwner(AssemblyKind.DEVICE, it)) }
        // 控制逻辑只引用声明的变量；按变量标识缩小接口变量的预取范围。
        val apis = apiSampler.sample(state.assets, controlVariables(state.resource.content))
        val now = System.currentTimeMillis()
        val request = definition + mapOf("action" to "control-preview", "observations" to observations, "apis" to apis,
            "now" to now, "state" to input.state, "singleStep" to input.singleStep)
        val output = evaluator.evaluate(assemblyMapper.writeValueAsString(request))
        val result = assemblyMapper.readValue(output, ScadaPreviewResult::class.java)
        ScadaPreviewView(state.revision, now, result)
    }

    suspend fun evaluate(input: ScadaPreviewInput): ScadaPreviewView = permits.withPermit {
        val state = store.previewState(input)
        val resources = state.assets.filter { it.id != state.resource.id } + state.resource
        val devices = resources.filter { it.kind == "VARIABLE" && it.content["source"] == "DEVICE" }
            .mapNotNull { it.content["deviceId"] as? String }.filter { it in state.devices }.toSet()
        val observations = devices.associateWith { telemetry.latest(AssemblyOwner(AssemblyKind.DEVICE, it)) }
        // 试算接口变量本身时只取它；表达式与函数可能引用任意变量，按全部接口变量预取。
        val target = if (state.resource.kind == "VARIABLE" && state.resource.content["source"] == "API") {
            setOf(state.resource.id)
        } else {
            null
        }
        val apis = apiSampler.sample(resources, target)
        val now = System.currentTimeMillis()
        val data = mapOf("action" to "preview", "assets" to state.assets, "resource" to state.resource,
            "arguments" to input.arguments, "observations" to observations, "apis" to apis, "now" to now)
        val encoded = assemblyMapper.writeValueAsString(data)
        val output = evaluator.evaluate(encoded)
        val result = assemblyMapper.readValue(output, ScadaPreviewResult::class.java)
        ScadaPreviewView(state.revision, now, result)
    }
}

data class ScadaPreviewInput(
    val resource: ScadaResourceSave,
    val arguments: List<Any?> = emptyList(),
)

data class ScadaPreviewResult(
    val value: Any?,
    val quality: String,
    val sampledAt: Long?,
    val message: String? = null,
    val inputs: List<ScadaVariableReading> = emptyList(),
)

data class ScadaPreviewView(val tenantRevision: String, val evaluatedAt: Long, val result: ScadaPreviewResult)

internal data class ScadaPreviewState(
    val revision: String,
    val assets: List<ScadaAsset>,
    val resource: ScadaAsset,
    val devices: Set<String>,
)

/** 临时状态不持久化，不允许通过试算请求替换已保存的逻辑或绑定。 */
data class ScadaControlPreviewInput(
    val assetId: String,
    val expectedRevision: String,
    val mode: String,
    val state: Map<String, Any?>? = null,
    val singleStep: Boolean = false,
)
