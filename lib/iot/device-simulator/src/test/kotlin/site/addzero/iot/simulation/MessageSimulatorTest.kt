package site.addzero.iot.simulation

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.reader.DeviceClients
import java.net.URI
import java.util.concurrent.CopyOnWriteArrayList

class MessageSimulatorTest {
    private fun engine(): DeviceSimulator {
        return DeviceSimulators.create()
    }
    private suspend fun eventually(condition: suspend () -> Boolean) = withTimeout(8000) {
        while (!condition()) delay(25)
    }

    @Test
    fun `真实消息支持字段映射指令反馈多个客户端且只读点不执行指令`() = runBlocking {
        val engine = engine()
        val config = engine.prepare(SimulationConfiguration("mqtt", engine.protocols().first { it.code == "mqtt" }.templates.first().points))
        val device = engine.start(config)
        val client = DeviceClients.create()
        val first = client.connect(DeviceConnection(device.connectionString))
        val second = client.connect(DeviceConnection(device.connectionString))
        try {
            val addresses = config.points.map { DeviceAddress(it.identifier, it.address) }
            assertTrue(first.read(addresses).all { it.quality == "OK" })
            assertTrue(second.read(addresses).all { it.quality == "OK" })
            assertEquals("OK", first.write(listOf(DeviceWrite("redLight", "device/command#/redLight", true))).single().quality)
            eventually { device.snapshot()["redLight"] == true && second.read(addresses).first { it.key == "redLight" }.value == true }
            first.write(listOf(DeviceWrite("alarm", "device/command#/alarm", true)))
            delay(150)
            assertEquals(false, device.snapshot()["alarm"])
            // Invalid command types must not change the virtual device.
            first.write(listOf(DeviceWrite("redLight", "device/command#/redLight", "bad")))
            delay(150)
            assertEquals(true, device.snapshot()["redLight"])
            device.update(mapOf("alarm" to true))
            eventually { first.read(addresses).first { it.key == "alarm" }.value == true }
        } finally { first.close(); second.close(); device.stop() }
    }

    @Test
    fun `保留消息不冒充新鲜数据而活着的 Broker 不掩盖设备数据过期`() = runBlocking {
        val engine = engine()
        val device = engine.start(SimulationConfiguration("mqtt", listOf(SimulationPoint("value", "device/value", 10)),
            mqtt = MessageSimulationOptions(publishIntervalMillis = 0)))
        val connection = DeviceConnection(device.connectionString.replace("max-age-ms=10000", "max-age-ms=500"), timeoutMillis = 500)
        val session = DeviceClients.create().connect(connection)
        try {
            val addresses = listOf(DeviceAddress("value", "device/value"))
            assertEquals("RETAINED", session.read(addresses).single().quality)
            device.update(mapOf("value" to 20))
            eventually { session.read(addresses).single().let { it.quality == "OK" && (it.value as Number).toInt() == 20 } }
            delay(650)
            val stale = session.read(addresses).single()
            assertEquals("STALE", stale.quality)
            assertNull(stale.value)
            session.write(listOf(DeviceWrite("invalid", "device/value", mapOf("unrelated" to 1))))
            val missing = session.read(listOf(DeviceAddress("missing", "device/value#/missing"))).single()
            assertEquals("INVALID_VALUE", missing.quality)
        } finally { session.close(); device.stop() }
    }

    @Test
    fun `原生订阅保留突发消息并在断线后让宿主重建订阅`() = runBlocking {
        val engine = engine()
        val config = SimulationConfiguration("mqtt", listOf(SimulationPoint("value", "device/value", 10)), mqtt = MessageSimulationOptions(publishIntervalMillis = 0))
        var device = engine.start(config)
        val uri = device.connectionString
        val client = DeviceClients.create()
        var session = client.connect(DeviceConnection(uri))
        val observations = CopyOnWriteArrayList<DeviceObservation>()
        var failure: Throwable? = null
        var subscriber = launch {
            try { session.observe(listOf(DeviceAddress("value", "device/value"))).collect { observations.add(it) } }
            catch (e: Exception) { failure = e }
        }
        try {
            eventually { observations.any { it.quality == "RETAINED" } }
            repeat(30) { device.update(mapOf("value" to it)) }
            eventually { observations.count { it.quality == "OK" } >= 30 }
            assertEquals((0..29).toList(), observations.filter { it.quality == "OK" }.map { (it.value as Number).toInt() })
            device.stop()
            eventually { failure != null }
            subscriber.join()
            session.close()
            device = engine.start(config.copy(port = URI(uri.substringAfter(':')).port))
            session = client.connect(DeviceConnection(uri))
            observations.clear()
            subscriber = launch { session.observe(listOf(DeviceAddress("value", "device/value"))).collect { observations.add(it) } }
            eventually { observations.isNotEmpty() }
            device.update(mapOf("value" to 77))
            eventually { observations.any { it.quality == "OK" && (it.value as Number).toInt() == 77 } }
        } finally { subscriber.cancelAndJoin(); session.close(); device.stop() }
    }
}
