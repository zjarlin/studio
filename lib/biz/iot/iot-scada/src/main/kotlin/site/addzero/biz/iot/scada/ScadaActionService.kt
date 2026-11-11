package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.AssemblyReader
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.iot.runtime.DeviceExecutions
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.onlineopenapi.OnlineOpenApiCaller
import site.addzero.onlineopenapi.OnlineOpenApiContent
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import java.math.BigDecimal
import kotlin.math.floor

// 在线调用能力已抽到 `online-openapi` 包：组态只保留旧名字的别名，
// 让画面动作、图元取值与既有调用方不必改签名，也不在组态里再放一份 HTTP 策略。
typealias ScadaHttpActionResponse = site.addzero.onlineopenapi.OnlineOpenApiResponse
typealias ScadaHttpRequest = site.addzero.onlineopenapi.OnlineOpenApiRequest
typealias ScadaHttpActionGateway = site.addzero.onlineopenapi.OnlineOpenApiGateway

/**
 * 画面运行态的 JVM 动作边界。项目成员、工程写权限、设备归属与变量类型均在服务端复核，
 * 前端不能通过伪造节点动作绕过现有 IoT 执行与资产事务。
 */
@Single
class ScadaActionService(
    private val assets: ScadaAssetStore,
    private val reader: AssemblyReader,
    private val sessions: DeviceSessionRegistry,
    private val flows: ScadaFlowService,
    private val http: ScadaHttpActionGateway? = null,
    /** 当前调用者身份；接口资产调用本站接口时由宿主网关注入，资产里不保存凭据。 */
    private val callContext: CallContextProvider? = null,
) {
    suspend fun execute(projectId: String, input: ScadaRuntimeActionInput): ScadaRuntimeActionResult {
        assets.authorize(projectId, write = true)
        val resolved = if (input.type == ScadaRuntimeActionType.WRITE_INPUT) {
            resolveInput(
                projectId,
                required(input.screenCode, "画面标识"),
                required(input.shapeId, "图形标识"),
                input.value,
                input.security,
            )
        } else null
        val output = when (input.type) {
            ScadaRuntimeActionType.WRITE_INPUT -> {
                val target = resolved ?: throw ValidationException("交互输入目标未解析")
                when (target.type) {
                    ScadaRuntimeActionType.WRITE_DEVICE -> writeDevice(projectId, target.target, target.value)
                    ScadaRuntimeActionType.SET_VARIABLE -> setVariable(projectId, target.target, target.value)
                    else -> throw ValidationException("交互输入目标类型不正确")
                }
            }
            ScadaRuntimeActionType.WRITE_DEVICE -> writeDevice(projectId, required(input.target, "设备动作目标"), input.value)
            ScadaRuntimeActionType.SET_VARIABLE -> setVariable(projectId, required(input.target, "变量动作目标"), input.value)
            ScadaRuntimeActionType.RUN_FLOW -> flows.run(
                projectId,
                required(input.flowKey, "流程标识"),
                mapOf("value" to input.value),
            )
            ScadaRuntimeActionType.RUN_SCRIPT -> flows.runScript(
                projectId,
                required(input.scriptCode, "脚本标识"),
                mapOf("value" to input.value),
            )
            ScadaRuntimeActionType.HTTP_REQUEST -> {
                val apiKey = input.apiKey?.trim()?.takeIf(String::isNotEmpty)
                if (apiKey != null) requestApi(projectId, apiKey, input.value)
                else request(required(input.target, "HTTP 动作地址"), input.value)
            }
        }
        return ScadaRuntimeActionResult(input.type, output = output, priority = resolved?.priority)
    }

    private data class ResolvedInput(
        val type: ScadaRuntimeActionType,
        val target: String,
        val value: Any?,
        val priority: Int,
    )

    /** 服务端以已保存画面为准解析绑定和安全区，忽略客户端自报目标。 */
    private fun resolveInput(
        projectId: String,
        screenCode: String,
        shapeId: String,
        rawValue: Any?,
        security: ScadaSecurityRequest?,
    ): ResolvedInput {
        val expectedTarget = "$screenCode:$shapeId"
        if (security?.scope != "POINT" || security.action != "write" || security.target != expectedTarget) {
            throw ValidationException("交互输入缺少匹配的 POINT/write 安全作用域")
        }
        val state = assets.state(projectId)
        val screen = state.assets.singleOrNull { it.kind == "SCREEN" && it.code == screenCode }
            ?: throw ValidationException("画面不存在或不属于当前项目")
        val drawing = screen.content["scadaDrawing"] as? Map<*, *>
            ?: throw ValidationException("画面缺少图纸")
        val shapes = drawing["shapes"] as? List<*> ?: emptyList<Any?>()
        val shape = shapes.mapNotNull { it as? Map<*, *> }.singleOrNull { it["id"] == shapeId }
            ?: throw ValidationException("交互图形不存在")
        val input = shape["input"] as? Map<*, *> ?: throw ValidationException("图形未配置交互输入")
        val binding = shape["binding"] as? Map<*, *> ?: throw ValidationException("交互图形未绑定目标")
        val value = normalizeInputValue(rawValue, input)
        val priority = (input["priority"] as? Number)?.toInt() ?: 0
        val variableId = binding["variableId"] as? String
        if (variableId != null) {
            val variable = state.assets.singleOrNull { it.kind == "VARIABLE" && it.id == variableId }
                ?: throw ValidationException("交互输入引用的项目变量不存在")
            return ResolvedInput(ScadaRuntimeActionType.SET_VARIABLE, variable.code, value, priority)
        }
        val deviceId = binding["deviceId"] as? String ?: throw ValidationException("交互输入缺少设备标识")
        val key = binding["key"] as? String ?: throw ValidationException("交互输入缺少设备点位")
        return ResolvedInput(ScadaRuntimeActionType.WRITE_DEVICE, "$deviceId.$key", value, priority)
    }

    private fun normalizeInputValue(rawValue: Any?, input: Map<*, *>): Any {
        return when (input["valueType"] ?: "number") {
            "number" -> {
                val value = (rawValue as? Number)?.toDouble() ?: throw ValidationException("模拟值输入必须是数值")
                val minimum = (input["minimum"] as? Number)?.toDouble() ?: 0.0
                val maximum = (input["maximum"] as? Number)?.toDouble() ?: 100.0
                val safeMinimum = (input["safeMinimum"] as? Number)?.toDouble() ?: minimum
                val safeMaximum = (input["safeMaximum"] as? Number)?.toDouble() ?: maximum
                val step = (input["step"] as? Number)?.toDouble() ?: 1.0
                if (!value.isFinite() || value !in safeMinimum..safeMaximum) {
                    throw ValidationException("输入值超出安全区 $safeMinimum..$safeMaximum")
                }
                val stepCount = (value - minimum) / step
                if (!stepCount.isFinite()) throw ValidationException("输入值无法按步长归一化")
                val steps = floor(stepCount + 0.5)
                val normalized = BigDecimal.valueOf(minimum)
                    .add(BigDecimal.valueOf(step).multiply(BigDecimal.valueOf(steps)))
                    .toDouble()
                if (!normalized.isFinite()) throw ValidationException("输入归一化结果不是有限数值")
                normalized.coerceIn(minimum, maximum)
            }
            "boolean" -> rawValue as? Boolean ?: throw ValidationException("离散值输入必须是布尔值")
            "string" -> (rawValue as? String)?.takeIf { it.length <= 10_000 }
                ?: throw ValidationException("字符串输入格式不正确或过长")
            else -> throw ValidationException("交互输入值类型不正确")
        }
    }

    private suspend fun writeDevice(projectId: String, target: String, value: Any?): Any? {
        val separator = target.indexOf('.')
        if (separator !in 1 until target.lastIndex || value == null) {
            throw ValidationException("设备动作目标应为 deviceId.propertyKey，且写入值不能为空")
        }
        val deviceId = target.substring(0, separator)
        val propertyKey = target.substring(separator + 1)
        val owner = AssemblyOwner(AssemblyKind.DEVICE, deviceId)
        reader.requireProject(owner, projectId)
        val connections = sessions.lease()
        return try {
            val execution = DeviceExecutions(reader.plan(reader.get(owner)), connections)
            val result = execution.write(propertyKey, value)
            if (result.quality != "OK") {
                throw ValidationException(
                    "写入设备 $target 失败（${result.quality}）${result.error.orEmpty()}",
                )
            }
            mapOf(
                "key" to result.key,
                "quality" to result.quality,
                "state" to result.state,
                "acknowledgement" to result.acknowledgement.name,
            )
        } finally {
            connections.close()
        }
    }

    private fun setVariable(projectId: String, code: String, value: Any?): Any? {
        assets.setInternalVariable(projectId, code, value)
        return value
    }

    private suspend fun request(url: String, value: Any?): ScadaHttpActionResponse {
        val gateway = http ?: throw ValidationException("当前宿主未配置 HTTP 动作网关")
        val body = assemblyMapper.writeValueAsString(value ?: emptyMap<String, Any?>())
        return gateway.send(
            ScadaHttpRequest("POST", url, mapOf("Content-Type" to "application/json"), body, principalToken()),
        )
    }

    /**
     * 接口资产运行：按已保存的 Postman 式配方发送请求。
     * 配方解析与 `{{name}}` 插值由 `OnlineOpenApiCaller` 统一实现，
     * 组态只负责「找到属于本项目的接口资产」与「取当前调用者令牌」。
     */
    private suspend fun requestApi(projectId: String, apiKey: String, value: Any?): ScadaHttpActionResponse {
        if (!OnlineOpenApiContent.KEY.matches(apiKey)) throw ValidationException("接口资产标识不合法")
        val asset = assets.state(projectId).assets
            .singleOrNull { it.kind == "API" && it.code == apiKey }
            ?: throw ValidationException("接口资产不存在或不属于当前项目：$apiKey")
        val gateway = http ?: throw ValidationException("当前宿主未配置 HTTP 动作网关")
        return OnlineOpenApiCaller(gateway, assemblyMapper).call(
            apiKey = apiKey,
            content = asset.content,
            value = value,
            callerToken = principalToken(),
        )
    }

    /**
     * 当前请求的访问令牌。只有宿主网关注入并带内网 origin 时才真正下发：
     * 业务层不判断目标地址，避免和网关的白名单策略各写一份。
     */
    private fun principalToken(): String? = callContext?.current?.accessToken


    private fun required(value: String?, name: String): String =
        value?.trim()?.takeIf { it.isNotEmpty() && it.length <= 2048 }
            ?: throw ValidationException("$name 不能为空或过长")
}
