package site.addzero.iot.reader

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceOperation
import site.addzero.iot.polling.*
import java.util.concurrent.TimeoutException

/**
 * 客户端只由构造参数注入：DI 宿主拿到的是进程级单例，无框架调用由 [DeviceReaders] 显式传入。
 * 不在类内自建客户端，避免每个 reader 各起一份 SSH 隧道池。
 */
@Single
internal class IndustrialDeviceReader(private val client: DeviceClient) : DeviceReader {
    override fun protocols() = client.protocols().filterNot { it.subscriptionBased && DeviceOperation.READ !in it.operations }.distinctBy { it.code }.map {
        ReadProtocol(it.code, it.name, it.connectionExample.orEmpty(), it.addressExample.orEmpty())
    }
    override fun validate(configuration: ReadConfiguration) = client.validate(
        DeviceConnection(configuration.connectionString, timeoutMillis = configuration.timeoutMillis),
        configuration.points.map { DeviceAddress(it.identifier, it.address) },
    )
    override suspend fun read(configuration: ReadConfiguration): List<PointReading> =
        withTimeoutOrNull(configuration.timeoutMillis) {
            validate(configuration)
            val session = client.connect(DeviceConnection(configuration.connectionString, timeoutMillis = configuration.timeoutMillis))
            try {
                val values = session.read(configuration.points.map { DeviceAddress(it.identifier, it.address) }).associateBy { it.key }
                configuration.points.map { point ->
                    val result = requireNotNull(values[point.identifier])
                    if (result.quality == "OK") point.convert(result.value)
                    else PointReading(point.identifier, null, result.value, result.quality, result.error)
                }
            } finally { withContext(NonCancellable) { session.close() } }
        } ?: throw TimeoutException("设备读取超时")
}

private fun ReadPoint.convert(raw: Any?): PointReading = try {
    require(raw != null) { "设备返回空值" }
    val value = if (scale == 1.0 && offset == 0.0) raw else {
        require(raw is Number) { "倍率和偏移只适用于数值点位" }
        (raw.toDouble() * scale + offset).also { require(it.isFinite()) { "换算结果不是有限数值" } }
    }
    require(value !is Double || value.isFinite()) { "设备返回非有限数值" }
    require(value !is Float || value.isFinite()) { "设备返回非有限数值" }
    PointReading(identifier, value, raw, "OK")
} catch (error: IllegalArgumentException) {
    PointReading(identifier, null, raw, "INVALID_VALUE", error.message)
}
