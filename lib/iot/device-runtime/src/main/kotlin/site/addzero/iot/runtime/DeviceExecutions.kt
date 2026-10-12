package site.addzero.iot.runtime

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.catch
import site.addzero.iot.device.*
import site.addzero.iot.model.ThingModels

class DeviceExecutions(val plan: DevicePlan, private val connections: DeviceConnections) {
    internal val configuration get() = plan.configuration

    suspend fun read(keys: Set<String>? = null): List<PropertySample> {
        val bindings = configuration.properties.filter { it.readAddress != null && (keys == null || it.key in keys) }
        require(keys == null || bindings.map { it.key }.toSet() == keys) { "请求包含尚未绑定或不可读属性" }
        return bindings.groupBy { it.connectionId }.flatMap { (connectionId, points) ->
            val connection = connection(connectionId)
            if (!connection.enabled) return@flatMap points.map { PropertySample(it.id, it.key, null, null, "DISABLED") }
            // 记录本次用到的会话，失败时据此判断能否安全丢弃。
            var usedSession: DeviceSession? = null
            try {
                val session = connections.session(connection.connection)
                usedSession = session
                val values = session.read(points.map { DeviceAddress(it.key, requireNotNull(it.readAddress)) }).associateBy { it.key }
                points.map { point ->
                    val result = values[point.key] ?: DeviceReading(point.key, null, "MISSING_RESULT")
                    sample(point, result)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                // 监听型会话持有设备注册态，丢掉就再也收不到设备的重注册；只让本次读失败。
                if (usedSession?.reconnectable != false) {
                    connections.invalidate(connection.connection)
                }
                points.map { PropertySample(it.id, it.key, null, null, "CONNECTION_ERROR", error = "设备读取失败（${error.javaClass.simpleName}）") }
            }
        }
    }

    suspend fun write(key: String, value: Any): DeviceWriteResult {
        val point = validateWrite(key, value)
        val raw = if (point.quadratic == 0.0 && point.scale == 1.0 && point.offset == 0.0) value else {
            require(value is Number) { "倍率仅适用于数值属性" }
            require(point.quadratic == 0.0) { "可写属性暂不支持二次项补偿" }
            val result = (value.toDouble() - point.offset) / point.scale
            require(result.isFinite()) { "逆换算结果不是有限数值" }
            if (result == kotlin.math.floor(result) && result >= Long.MIN_VALUE.toDouble() && result < Long.MAX_VALUE.toDouble()) result.toLong() else result
        }
        val target = connection(point.connectionId)
        require(target.enabled) { "设备连接已停用" }
        val session = connections.session(target.connection)
        return session.write(listOf(DeviceWrite(key, requireNotNull(point.writeAddress), raw))).single()
    }

    suspend fun invoke(key: String, input: Any? = null): ActionResult = executeAction(key, input)
    fun events(key: String) = observeThingEvent(key)

    /** Native message ingestion. Host owns reconnect, quality persistence and backpressure. */
    fun observe(connectionId: String) = flow {
        val points = configuration.properties.filter { it.connectionId == connectionId && it.readAddress != null }
        val target = connection(connectionId)
        val source = flow {
            val session = session(connectionId)
            session.observe(points.map { DeviceAddress(it.key, requireNotNull(it.readAddress)) }).collect { observation ->
                val point = requireNotNull(points.find { it.key == observation.key })
                val reading = DeviceReading(observation.key, observation.value, observation.quality, observation.sourceTimeMillis,
                    if (observation.quality == "OK") null else "设备报文状态：${observation.quality}")
                emit(listOf(sample(point, reading)))
            }
        }
        source.catch { error ->
            connections.invalidate(target.connection)
            emit(points.map { PropertySample(it.id, it.key, null, null, "CONNECTION_ERROR", error = "设备消息订阅中断（${error.javaClass.simpleName}）") })
            throw error
        }.collect { emit(it) }
    }

    internal suspend fun session(id: String): DeviceSession {
        val target = connection(id)
        require(target.enabled) { "设备连接已停用" }
        return connections.session(target.connection)
    }
    internal fun validateWrite(key: String, value: Any): PropertyBinding {
        val property = requireNotNull(plan.model.properties.find { it.key == key }) { "属性不存在：$key" }
        require(property.writable) { "属性只读：$key" }
        val point = requireNotNull(configuration.properties.find { it.key == key && it.writeAddress != null }) { "属性尚未配置写入地址：$key" }
        ThingModels.validateValue(property.schema, value)
        return point
    }

    private fun connection(id: String): ConfiguredConnection = requireNotNull(configuration.connections.find { it.id == id }) { "设备连接不存在" }

    private fun sample(point: PropertyBinding, result: DeviceReading): PropertySample {
        if (result.quality != "OK") return PropertySample(point.id, point.key, null, result.value, result.quality, result.sourceTimeMillis, result.error)
        return try {
            val raw = requireNotNull(result.value) { "设备返回空值" }
            val value = if (point.quadratic == 0.0 && point.scale == 1.0 && point.offset == 0.0) raw else {
                require(raw is Number) { "倍率仅适用于数值属性" }
                val rawValue = raw.toDouble()
                (point.quadratic * rawValue * rawValue + rawValue * point.scale + point.offset).also { require(it.isFinite()) { "换算结果不是有限数值" } }
            }
            val property = plan.model.properties.first { it.key == point.key }
            ThingModels.validateValue(property.schema, value)
            PropertySample(point.id, point.key, value, raw, "OK", result.sourceTimeMillis)
        } catch (error: IllegalArgumentException) {
            PropertySample(point.id, point.key, null, result.value, "INVALID_VALUE", result.sourceTimeMillis, error.message)
        }
    }
}
