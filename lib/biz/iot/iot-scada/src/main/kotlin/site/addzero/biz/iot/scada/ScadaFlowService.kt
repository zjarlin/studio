package site.addzero.biz.iot.scada

import kotlinx.coroutines.delay
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.AssemblyReader
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DeviceExecutions
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.platform.core.ValidationException
import site.addzero.studio.scada.runtime.ScadaEvaluator

/**
 * 流程编排的项目内执行器：读取当前业务项目已保存的 FLOW 资产，在 JVM 内解释执行。
 * 流程使用现有业务项目与 JVM 执行器；设备读写沿用设备装配页已保存的连接与绑定。
 * 表达式中只允许白名单引用与四则比较，禁止在流程内容中执行任意脚本。
 */
@Single
class ScadaFlowService(
    private val assets: ScadaAssetStore,
    private val reader: AssemblyReader,
    private val sessions: DeviceSessionRegistry,
    private val evaluator: ScadaEvaluator,
    private val telemetry: TelemetryQueries,
) {
    suspend fun run(projectId: String, flowCode: String, input: Map<String, Any?>): ScadaFlowRunView {
        // 流程可能写入设备，直接调用与画面动作均须在执行前复核工程权限。
        assets.authorize(projectId, write = true)
        val state = assets.state(projectId)
        val asset = state.assets.find { it.kind == "FLOW" && it.code == flowCode }
            ?: throw ValidationException("流程不存在：$flowCode")
        val nodes = (asset.content["nodes"] as? List<*>).orEmpty().mapNotNull { it as? Map<*, *> }
        val connections = (asset.content["connections"] as? List<*>).orEmpty().mapNotNull { it as? Map<*, *> }
        val nodesById = nodes.mapNotNull { node -> (node["nodeId"] as? String)?.let { it to node } }.toMap()

        val values = linkedMapOf<String, Any?>()
        values.putAll(input)
        val outputs = linkedMapOf<String, Any?>()
        val logs = mutableListOf<ScadaFlowRunLog>()
        val executions = mutableMapOf<String, DeviceExecutions>()
        val exchanges = sessions.lease()
        val visited = linkedSetOf<String>()

        suspend fun log(nodeId: String, level: String, message: String) {
            logs += ScadaFlowRunLog(nodeId, level, message)
        }

        suspend fun visit(nodeId: String) {
            if (!visited.add(nodeId)) {
                return
            }
            val node = nodesById[nodeId] ?: return
            val type = node["type"] as? String ?: return
            val config: Map<*, *> = node["config"] as? Map<*, *> ?: emptyMap<String, Any?>()
            log(nodeId, "DEBUG", "执行节点 ${node["name"] ?: nodeId}")
            val nextPort = executeNode(projectId, state.assets, nodeId, type, config, values, outputs, executions, exchanges, ::log)
            for (connection in connections) {
                if (connection["fromNodeId"] == nodeId && connection["fromPort"] == nextPort) {
                    (connection["toNodeId"] as? String)?.let { visit(it) }
                }
            }
        }

        try {
            val roots = nodesById.values.filter { node ->
                val id = node["nodeId"] as? String
                connections.none { it["toNodeId"] == id }
            }
            for (root in roots) {
                (root["nodeId"] as? String)?.let { visit(it) }
            }
        } finally {
            exchanges.close()
        }
        return ScadaFlowRunView(projectId, flowCode, "COMPLETED", outputs, logs)
    }

    private suspend fun executeNode(
        projectId: String,
        projectAssets: List<ScadaAsset>,
        nodeId: String,
        type: String,
        config: Map<*, *>,
        values: MutableMap<String, Any?>,
        outputs: MutableMap<String, Any?>,
        executions: MutableMap<String, DeviceExecutions>,
        exchanges: DeviceConnections,
        log: suspend (String, String, String) -> Unit,
    ): String = when (type) {
        "INJECT" -> {
            val variable = config["variable"]?.toString()
            if (!variable.isNullOrBlank()) {
                val value = config["value"]
                values[variable] = value
                outputs[variable] = value
            }
            "out"
        }
        "INTERVAL" -> "out"
        "CONDITION" -> {
            val expression = config["expression"]?.toString()
                ?: throw ValidationException("条件节点缺少表达式")
            if (ScadaFlowExpression.evaluateBoolean(expression, values)) "true" else "false"
        }
        "FUNCTION" -> {
            val expression = config["expression"]?.toString()
                ?: throw ValidationException("函数节点缺少表达式")
            val variable = config["output"]?.toString() ?: "value"
            val value = ScadaFlowExpression.evaluate(expression, values)
            values[variable] = value
            outputs[variable] = value
            "out"
        }
        "DEVICE_READ" -> {
            val deviceId = required(config, "deviceId")
            val propertyKey = required(config, "propertyKey")
            val variable = config["output"]?.toString() ?: propertyKey
            val value = readDevice(projectId, deviceId, propertyKey, executions, exchanges)
            values[variable] = value
            outputs[variable] = value
            "out"
        }
        "DEVICE_WRITE" -> {
            val deviceId = required(config, "deviceId")
            val propertyKey = required(config, "propertyKey")
            val value = config["value"] ?: values[config["variable"]?.toString()]
            writeDevice(projectId, deviceId, propertyKey, value, executions, exchanges)
            log(nodeId, "INFO", "写入设备 $deviceId.$propertyKey = $value")
            "out"
        }
        "DELAY" -> {
            val millis = (config["millis"] as? Number)?.toLong()?.coerceIn(0, 60_000) ?: 0L
            delay(millis)
            "out"
        }
        "LOG" -> {
            log(nodeId, config["level"]?.toString() ?: "INFO", config["message"]?.toString() ?: "流程日志")
            "out"
        }
        "WS_OUT" -> {
            val variable = config["variable"]?.toString() ?: "value"
            outputs[variable] = values[variable]
            "out"
        }
        "SCREEN_ACTION" -> "out"
        "SCRIPT" -> {
            // 调用项目里的脚本资产：脚本内容与沙箱语义由共享解释器负责，流程只负责取值与回写。
            val scriptCode = required(config, "scriptCode")
            val variable = config["output"]?.toString()
            val result = executeScript(projectAssets, scriptCode, values)
            if (!variable.isNullOrBlank()) {
                values[variable] = result
                outputs[variable] = result
            }
            "out"
        }
        else -> throw ValidationException("未知流程节点类型：$type")
    }

    /**
     * 执行一个脚本资产：把流程变量、项目资产与设备采样交给共享解释器，取执行后的变量表作为结果。
     * 复用共享解释器的 `script` 动作（与脚本页同源），因此语法、作用域与安全边界只有一份实现。
     * 返回 `__result`（脚本显式写出的结果变量）或整个变量表，供上层按需回写。
     */
    suspend fun runScript(projectId: String, scriptCode: String, input: Map<String, Any?>): Any? {
        assets.authorize(projectId, write = true)
        val projectAssets = assets.state(projectId).assets
        return executeScript(projectAssets, scriptCode, input)
    }

    private suspend fun executeScript(projectAssets: List<ScadaAsset>, scriptCode: String, values: Map<String, Any?>): Any? {
        val script = projectAssets.find { it.kind == "SCRIPT" && it.code == scriptCode }
            ?: throw ValidationException("脚本不存在：$scriptCode")
        val source = script.content["source"] as? String
            ?: throw ValidationException("脚本缺少源码：$scriptCode")
        val deviceIds = projectAssets.filter { it.kind == "VARIABLE" && it.content["source"] == "DEVICE" }
            .mapNotNull { it.content["deviceId"] as? String }.toSet()
        val observations = deviceIds.associateWith { telemetry.latest(AssemblyOwner(AssemblyKind.DEVICE, it)) }
        val payload = assemblyMapper.writeValueAsString(
            mapOf("action" to "script", "scriptCode" to scriptCode, "source" to source,
                "variables" to values, "assets" to projectAssets, "observations" to observations,
                "now" to System.currentTimeMillis()),
        )
        val output = evaluator.evaluate(payload)
        val result = assemblyMapper.readValue(output, Map::class.java) as Map<*, *>
        return result["__result"] ?: result
    }

    private suspend fun readDevice(
        projectId: String,
        deviceId: String,
        propertyKey: String,
        executions: MutableMap<String, DeviceExecutions>,
        exchanges: DeviceConnections,
    ): Any? {
        val execution = execution(projectId, deviceId, executions, exchanges)
        val sample = execution.read(setOf(propertyKey)).singleOrNull()
            ?: throw ValidationException("读取设备 $deviceId.$propertyKey 无结果")
        if (sample.quality != "OK") {
            throw ValidationException("读取设备 $deviceId.$propertyKey 失败（${sample.quality}）${sample.error.orEmpty()}")
        }
        return sample.value
    }

    private suspend fun writeDevice(
        projectId: String,
        deviceId: String,
        propertyKey: String,
        value: Any?,
        executions: MutableMap<String, DeviceExecutions>,
        exchanges: DeviceConnections,
    ) {
        val execution = execution(projectId, deviceId, executions, exchanges)
        val payload = value ?: throw ValidationException("写入设备 $deviceId.$propertyKey 的值不能为空")
        val result = execution.write(propertyKey, payload)
        if (result.quality != "OK") {
            throw ValidationException("写入设备 $deviceId.$propertyKey 失败（${result.quality}）${result.error.orEmpty()}")
        }
    }

    private suspend fun execution(
        projectId: String,
        deviceId: String,
        executions: MutableMap<String, DeviceExecutions>,
        exchanges: DeviceConnections,
    ): DeviceExecutions {
        executions[deviceId]?.let { return it }
        val owner = AssemblyOwner(AssemblyKind.DEVICE, deviceId)
        reader.requireProject(owner, projectId)
        val view = reader.get(owner)
        val created = DeviceExecutions(reader.plan(view), exchanges)
        executions[deviceId] = created
        return created
    }

    private fun required(config: Map<*, *>, name: String): String =
        config[name]?.toString()?.takeIf { it.isNotBlank() }
            ?: throw ValidationException("节点配置缺少 $name")
}

data class ScadaFlowRunLog(val nodeId: String, val level: String, val message: String)

data class ScadaFlowRunView(
    val projectId: String,
    val flowKey: String,
    val state: String,
    val outputs: Map<String, Any?>,
    val logs: List<ScadaFlowRunLog>,
)
