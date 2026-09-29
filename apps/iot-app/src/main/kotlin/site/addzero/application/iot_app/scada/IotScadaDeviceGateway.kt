package site.addzero.application.iot_app.scada

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.AssemblyReader
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DeviceExecutions
import site.addzero.studio.scada.internal.ScadaDeviceGateway
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

/**
 * 把 SCADA 流程的设备读写节点接到 IoT 设备装配配置。
 *
 * deviceId 使用 iot_device 主键；propertyKey 使用物模型属性 key。实际连接、协议地址、
 * 倍率与二次补偿全部沿用设备装配页已保存的绑定，避免在流程里复制一套连接配置。
 */
@Single(binds = [ScadaDeviceGateway::class])
class IotScadaDeviceGateway(
    private val assemblies: AssemblyReader,
    private val client: DeviceClient,
) : ScadaDeviceGateway {
    private val mutex = Mutex()
    private val connections = DeviceConnections(client)
    private val executions = mutableMapOf<String, Cached>()

    private data class Cached(val revision: String, val execution: DeviceExecutions)

    override suspend fun read(deviceId: String, propertyKey: String): JsonElement? {
        val execution = execution(deviceId)
        val sample = execution.read(setOf(propertyKey)).singleOrNull()
            ?: return null
        if (sample.quality != "OK") {
            throw IllegalStateException("读取设备 $deviceId.$propertyKey 失败（${sample.quality}）${sample.error.orEmpty()}")
        }
        return sample.value.toJson()
    }

    override suspend fun write(deviceId: String, propertyKey: String, value: JsonElement?) {
        val execution = execution(deviceId)
        val result = execution.write(propertyKey, value?.toPlainAny() ?: JsonNull)
        if (result.quality != "OK") {
            throw IllegalStateException("写入设备 $deviceId.$propertyKey 失败（${result.quality}）${result.error.orEmpty()}")
        }
    }

    private suspend fun execution(deviceId: String): DeviceExecutions = mutex.withLock {
        val view = assemblies.get(AssemblyOwner(AssemblyKind.DEVICE, deviceId))
        val cached = executions[deviceId]
        if (cached != null && cached.revision == view.revision) return@withLock cached.execution
        val created = DeviceExecutions(assemblies.plan(view), connections)
        executions[deviceId] = Cached(view.revision, created)
        created
    }

    suspend fun close() = withContext(NonCancellable) { connections.close() }
}

private fun Any?.toJson(): JsonElement = when (this) {
    null -> JsonNull
    is JsonElement -> this
    is Boolean -> JsonPrimitive(this)
    is Number -> JsonPrimitive(this)
    is String -> JsonPrimitive(this)
    is List<*> -> JsonArray(map { it.toJson() })
    else -> JsonPrimitive(toString())
}

private fun JsonElement.toPlainAny(): Any = when (this) {
    is JsonNull -> JsonNull
    is JsonPrimitive -> booleanOrNull ?: longOrNull ?: doubleOrNull ?: content
    is JsonArray -> map { it.toPlainAny() }
    else -> toString()
}
