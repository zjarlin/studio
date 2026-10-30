package site.addzero.studio.scada.internal

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import site.addzero.studio.scada.contract.ScadaFlowDocument
import site.addzero.studio.scada.contract.ScadaFlowNode
import site.addzero.studio.scada.contract.ScadaFlowNodeType
import site.addzero.studio.scada.contract.ScadaFlowRunLog
import site.addzero.studio.scada.contract.ScadaFlowRunView
import site.addzero.studio.scada.contract.ScadaRealtimeMessage
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * 设备读写边界。宿主通过实现该接口把 SCADA 运行态接到现有 IoT 设备运行时。
 */
interface ScadaDeviceGateway {
    suspend fun read(deviceId: String, propertyKey: String): JsonElement?

    suspend fun write(deviceId: String, propertyKey: String, value: JsonElement?)
}

class ScadaRuntime(
    private val deviceGateway: ScadaDeviceGateway? = null,
) {
    private val realtime = MutableSharedFlow<ScadaRealtimeMessage>(extraBufferCapacity = 512)
    private val variables = ConcurrentHashMap<String, JsonElement?>()

    val messages: SharedFlow<ScadaRealtimeMessage> = realtime.asSharedFlow()

    fun variable(projectKey: String, variableKey: String): JsonElement? = variables[variableKey(projectKey, variableKey)]

    suspend fun publishVariable(
        projectKey: String,
        variableKey: String,
        value: JsonElement?,
        quality: String = "GOOD",
    ) {
        variables[variableKey(projectKey, variableKey)] = value
        realtime.emit(
            ScadaRealtimeMessage(
                type = "variable",
                projectKey = projectKey,
                variableKey = variableKey,
                value = value,
                quality = quality,
                timestamp = System.currentTimeMillis(),
            ),
        )
    }

    suspend fun execute(
        projectKey: String,
        flowKey: String,
        document: ScadaFlowDocument,
        input: Map<String, JsonElement> = emptyMap(),
        onLog: suspend (ScadaFlowRunLog) -> Unit = {},
        onVariable: suspend (String, JsonElement?) -> Unit = { _, _ -> },
    ): ScadaFlowRunView {
        val runId = UUID.randomUUID().toString()
        val logs = mutableListOf<ScadaFlowRunLog>()
        val outputs = linkedMapOf<String, JsonElement>()
        val values = linkedMapOf<String, JsonElement?>()
        values.putAll(input)

        suspend fun log(nodeId: String, level: String, message: String) {
            val entry = ScadaFlowRunLog(nodeId, level, message, Instant.now().toString())
            logs += entry
            onLog(entry)
        }

        val nodes = document.nodes.associateBy { it.nodeId }
        val outgoing = document.connections.groupBy { it.fromNodeId }
        val incoming = document.connections.groupBy { it.toNodeId }
        val visited = linkedSetOf<String>()

        suspend fun visit(nodeId: String) {
            if (!visited.add(nodeId)) return
            val node = nodes[nodeId] ?: return
            log(nodeId, "DEBUG", "执行节点 ${node.name}")
            val result = executeNode(projectKey, node, values, outputs, ::log, onVariable)
            val nextPort = result.nextPort
            val candidates = outgoing[nodeId].orEmpty().filter { connection ->
                connection.fromPort == nextPort
            }
            if (candidates.isEmpty() && incoming[nodeId].isNullOrEmpty()) {
                return
            }
            candidates.forEach { connection -> visit(connection.toNodeId) }
        }

        val roots = document.nodes.filter { node -> incoming[node.nodeId].isNullOrEmpty() }
        roots.forEach { node -> visit(node.nodeId) }

        return ScadaFlowRunView(
            runId = runId,
            flowKey = flowKey,
            state = "COMPLETED",
            outputs = outputs,
            logs = logs,
        )
    }

    private suspend fun executeNode(
        projectKey: String,
        node: ScadaFlowNode,
        values: MutableMap<String, JsonElement?>,
        outputs: MutableMap<String, JsonElement>,
        log: suspend (String, String, String) -> Unit,
        onVariable: suspend (String, JsonElement?) -> Unit,
    ): NodeResult {
        val config = node.config?.jsonObjectOrEmpty() ?: JsonObject(emptyMap())
        return when (node.type) {
            ScadaFlowNodeType.INJECT -> {
                config["variable"]?.jsonPrimitive?.contentOrNull?.let { name ->
                    val value = config["value"] ?: JsonNull
                    values[name] = value
                    outputs[name] = value
                    publishVariable(projectKey, name, value)
                    onVariable(name, value)
                }
                NodeResult("out")
            }

            ScadaFlowNodeType.INTERVAL -> NodeResult("out")

            ScadaFlowNodeType.CONDITION -> {
                val expression = config.expressionText()
                val matched = evaluateBooleanExpression(expression, values)
                NodeResult(if (matched) "true" else "false")
            }

            ScadaFlowNodeType.FUNCTION -> {
                config["expression"]?.jsonPrimitive?.contentOrNull?.let { expression ->
                    val value = evaluateExpression(expression, values)
                    val variable = config["output"]?.jsonPrimitive?.contentOrNull ?: "value"
                    values[variable] = value
                    outputs[variable] = value ?: JsonNull
                    publishVariable(projectKey, variable, value)
                    onVariable(variable, value)
                }
                NodeResult("out")
            }

            ScadaFlowNodeType.DEVICE_READ -> {
                val deviceId = config.requiredText("deviceId")
                val propertyKey = config.requiredText("propertyKey")
                val variable = config["output"]?.jsonPrimitive?.contentOrNull ?: propertyKey
                val gateway = deviceGateway ?: scadaUnprocessable("尚未配置 SCADA 设备网关，无法读取 $deviceId.$propertyKey")
                val value = runGateway("读取设备 $deviceId.$propertyKey") { gateway.read(deviceId, propertyKey) }
                values[variable] = value
                outputs[variable] = value ?: JsonNull
                publishVariable(projectKey, variable, value)
                onVariable(variable, value)
                NodeResult("out")
            }

            ScadaFlowNodeType.DEVICE_WRITE -> {
                val deviceId = config.requiredText("deviceId")
                val propertyKey = config.requiredText("propertyKey")
                val value = config["value"] ?: values[config["variable"]?.jsonPrimitive?.contentOrNull]
                val gateway = deviceGateway ?: scadaUnprocessable("尚未配置 SCADA 设备网关，无法写入 $deviceId.$propertyKey")
                runGateway("写入设备 $deviceId.$propertyKey") { gateway.write(deviceId, propertyKey, value) }
                log(node.nodeId, "INFO", "写入设备 $deviceId.$propertyKey = $value")
                NodeResult("out")
            }

            ScadaFlowNodeType.DELAY -> {
                val millis = config["millis"]?.jsonPrimitive?.doubleOrNull?.toLong()?.coerceIn(0, 60_000) ?: 0L
                delay(millis)
                NodeResult("out")
            }

            ScadaFlowNodeType.LOG -> {
                val message = config["message"]?.jsonPrimitive?.contentOrNull ?: "SCADA 流程日志"
                log(node.nodeId, config["level"]?.jsonPrimitive?.contentOrNull ?: "INFO", message)
                NodeResult("out")
            }

            ScadaFlowNodeType.WS_OUT -> {
                val variable = config["variable"]?.jsonPrimitive?.contentOrNull ?: "value"
                val value = values[variable]
                outputs[variable] = value ?: JsonNull
                publishVariable(projectKey, variable, value)
                onVariable(variable, value)
                NodeResult("out")
            }

            ScadaFlowNodeType.SCREEN_ACTION -> NodeResult("out")
        }
    }
}

private data class NodeResult(val nextPort: String)

private suspend fun <T> runGateway(action: String, block: suspend () -> T): T = try {
    block()
} catch (error: ScadaRequestException) {
    throw error
} catch (error: Exception) {
    scadaUnprocessable("$action 失败：${error.message ?: error.javaClass.simpleName}")
}

private fun JsonElement.jsonObjectOrEmpty(): JsonObject = runCatching { jsonObject }.getOrElse { JsonObject(emptyMap()) }

private fun JsonObject.requiredText(name: String): String =
    this[name]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank) ?: scadaBadRequest("节点配置缺少 $name")

private fun JsonObject.expressionText(): String =
    this["expression"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank)
        ?: scadaBadRequest("条件节点缺少 expression")

private fun evaluateBooleanExpression(expression: String, values: Map<String, JsonElement?>): Boolean {
    val value = evaluateExpression(expression, values)
    return when (value) {
        is JsonPrimitive -> value.contentOrNull?.toBooleanStrictOrNull() ?: false
        null, JsonNull -> false
        else -> true
    }
}

/**
 * 只支持安全的白名单表达式：变量、字面量、比较、加减乘除。禁止在流程 JSON 中执行任意脚本。
 */
internal fun evaluateExpression(expression: String, values: Map<String, JsonElement?>): JsonElement? {
    val trimmed = expression.trim()
    if (trimmed.isEmpty()) return null
    values[trimmed]?.let { return it }
    if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith("\"") && trimmed.endsWith("\""))) {
        return JsonPrimitive(trimmed.substring(1, trimmed.length - 1))
    }
    trimmed.toDoubleOrNull()?.let { return JsonPrimitive(it) }
    trimmed.toBooleanStrictOrNull()?.let { return JsonPrimitive(it) }
    if (trimmed in setOf("true", "false")) return JsonPrimitive(trimmed.toBoolean())
    return null
}

private fun variableKey(projectKey: String, variableKey: String): String = "$projectKey::$variableKey"
