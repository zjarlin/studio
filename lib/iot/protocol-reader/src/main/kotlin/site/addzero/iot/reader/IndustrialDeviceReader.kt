package site.addzero.iot.reader

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.apache.plc4x.java.api.types.PlcResponseCode
import org.koin.core.annotation.Single
import site.addzero.iot.polling.DeviceReader
import site.addzero.iot.polling.PointReading
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import site.addzero.iot.polling.ReadProtocol
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

@Single
internal class IndustrialDeviceReader : DeviceReader {
    private val manager = discoverDrivers()

    override fun protocols(): List<ReadProtocol> = manager.protocolCodes.sorted().map { code ->
        val protocol = manager.getDriver(code).descriptor()
        ReadProtocol(code, protocol.name, protocol.connectionExample.orEmpty(), protocol.addressExample.orEmpty())
    }

    override fun validate(configuration: ReadConfiguration) {
        val driver = try {
            manager.getDriverForUrl(configuration.connectionString)
        } catch (_: Exception) {
            throw IllegalArgumentException("连接地址的协议格式不合法或驱动未安装")
        }
        // Driver-level tag parsing does not connect to a device.
        configuration.points.forEach { point ->
            try {
                requireNotNull(driver.prepareTag(point.address))
            } catch (_: Exception) {
                throw IllegalArgumentException("点位 ${point.identifier} 地址不合法，请检查 ${driver.protocolName} 的地址和数据类型")
            }
        }
    }

    override suspend fun read(configuration: ReadConfiguration): List<PointReading> =
        withTimeoutOrNull(configuration.timeoutMillis) { readOnce(configuration) }
            ?: throw TimeoutException("设备读取超时")

    private suspend fun readOnce(configuration: ReadConfiguration): List<PointReading> = withContext(Dispatchers.IO) {
        validate(configuration)
        val url = configuration.timedConnectionString()
        // Obtain the unconnected instance so failed handshakes also reach use's cleanup.
        manager.getDriverForUrl(url).getConnection(url).use { connection ->
            runInterruptible { connection.connect() }
            check(connection.metadata.isReadSupported) { "该设备连接不支持读取" }
            val builder = connection.readRequestBuilder()
            configuration.points.forEach { builder.addTagAddress(it.identifier, it.address) }
            val pending = builder.build().execute()
            try {
                val response = runInterruptible { pending.get(configuration.timeoutMillis, TimeUnit.MILLISECONDS) }
                configuration.points.map { point ->
                    val code = response.getResponseCode(point.identifier)
                    if (code != PlcResponseCode.OK) {
                        PointReading(point.identifier, null, null, code.name, "设备返回 ${code.name}")
                    } else {
                        point.convert(response.getPlcValue(point.identifier)?.neutralValue())
                    }
                }
            } finally {
                if (!pending.isDone) pending.cancel(true)
            }
        }
    }
}

private fun ReadConfiguration.timedConnectionString(): String {
    val base = connectionString.substringBefore('?')
    val options = connectionString.substringAfter('?', "").split('&')
        .filter(String::isNotBlank).associate { it.substringBefore('=') to it.substringAfter('=', "") }.toMutableMap()
    options["request-timeout-ms"] = timeoutMillis.toString()
    options["tcp.connect-timeout-ms"] = timeoutMillis.toString()
    return base + "?" + options.entries.joinToString("&") { "${it.key}=${it.value}" }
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
