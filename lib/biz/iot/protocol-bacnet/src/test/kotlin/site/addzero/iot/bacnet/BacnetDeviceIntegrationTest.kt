package site.addzero.iot.bacnet

import com.serotonin.bacnet4j.LocalDevice
import com.serotonin.bacnet4j.npdu.ip.IpNetworkBuilder
import com.serotonin.bacnet4j.obj.AnalogInputObject
import com.serotonin.bacnet4j.obj.BinaryInputObject
import com.serotonin.bacnet4j.transport.DefaultTransport
import com.serotonin.bacnet4j.type.enumerated.BinaryPV
import com.serotonin.bacnet4j.type.enumerated.EngineeringUnits
import com.serotonin.bacnet4j.type.enumerated.Polarity
import com.serotonin.bacnet4j.type.enumerated.PropertyIdentifier
import com.serotonin.bacnet4j.type.primitive.Real
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceOperation
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.concurrent.TimeoutException

class BacnetDeviceIntegrationTest {
    private val client = BacnetDeviceClients.create()
    private val temperature = DeviceAddress("temperature", "analog-input:0/present-value")

    @Test
    fun `真实 UDP 读取浮点二态字符串和数组长度且不泄漏 SDK 类型`() = runBlocking {
        BacnetFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val values = session.read(listOf(temperature,
                    DeviceAddress("running", "binary-input:3/present-value"),
                    DeviceAddress("name", "0:0/77"),
                    DeviceAddress("count", "device:321/object-list/0")))
                assertTrue(values.all { it.quality == "OK" }, values.toString())
                assertEquals(-7.25, values[0].value)
                assertEquals(true, values[1].value)
                assertEquals("示例温度", values[2].value)
                assertEquals(3L, values[3].value)
                assertTrue(values.all { it.sourceTimeMillis == null })
                server.temperature.writePropertyInternal(PropertyIdentifier.presentValue, Real(18.5f))
                assertEquals(18.5, session.read(listOf(temperature)).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `未知对象和属性独立失败而不补零且合法点位仍可读取`() = runBlocking {
        BacnetFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val values = session.read(listOf(
                    DeviceAddress("wrongType", "analog-output:0/present-value"),
                    DeviceAddress("missing", "analog-input:999/present-value"),
                    DeviceAddress("property", "analog-input:0/999"), temperature))
                values.take(3).forEach {
                    assertEquals("BACNET_ERROR", it.quality, it.toString())
                    assertNull(it.value)
                    assertFalse(it.error.isNullOrBlank())
                }
                assertEquals("OK", values.last().quality)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `断线抛出普通超时且原端口恢复后读取新值`() = runBlocking {
        val server = BacnetFixture()
        val session = client.connect(server.connection(timeoutMillis = 700))
        try {
            assertEquals(-7.25, session.read(listOf(temperature)).single().value)
            server.close()
            assertThrows(TimeoutException::class.java) {
                runBlocking { session.read(listOf(temperature)) }
            }
            BacnetFixture(server.port).use { recovered ->
                recovered.temperature.writePropertyInternal(PropertyIdentifier.presentValue, Real(21.75f))
                assertEquals(21.75, session.read(listOf(temperature)).single().value)
            }
        } finally {
            session.close()
            server.close()
        }
    }

    @Test
    fun `外层取消保持语义且关闭会话释放本地端口`() = runBlocking {
        DatagramSocket(0, InetAddress.getLoopbackAddress()).use { silent ->
            val localPort = freePort()
            val connection = DeviceConnection(
                "bacnet:udp://127.0.0.1:${silent.localPort}?local-address=127.0.0.1&local-port=$localPort", "bacnet", 5000)
            val session = client.connect(connection)
            try {
                assertThrows(TimeoutCancellationException::class.java) {
                    runBlocking { withTimeout(100) { session.read(listOf(temperature)) } }
                }
                val waiting = async { runCatching { session.read(listOf(temperature)) } }
                delay(100)
                session.close()
                val result = withTimeout(1000) { waiting.await() }
                assertInstanceOf(IllegalStateException::class.java, result.exceptionOrNull())
            } finally {
                session.close()
            }
            // close() 之后端口由内核异步回收，立即重绑会偶发失败；
            // 这里在有界时间内重试，仍然验证端口最终确实被释放。
            rebindEventually(localPort)
        }
    }

    @Test
    fun `观察通过真实读取返回初值和变化`() = runBlocking {
        BacnetFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(3000) { session.observe(listOf(temperature), 100).take(2).toList() } }
                delay(250)
                server.temperature.writePropertyInternal(PropertyIdentifier.presentValue, Real(9.5f))
                val values = observed.await()
                assertEquals(listOf(-7.25, 9.5), values.map { it.value })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `离线目录只声明实际能力并拒绝错误配置`() {
        val protocol = client.protocols().single()
        assertEquals(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), protocol.operations)
        assertFalse(protocol.subscriptionBased)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(temperature))
        listOf("bacnet:tcp://127.0.0.1:47808", "bacnet:udp://127.0.0.1:0",
            "bacnet:udp://127.0.0.1?local-port=1&local-port=2", "bacnet:udp://127.0.0.1?unknown=1").forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        val connection = DeviceConnection("bacnet:udp://127.0.0.1:47808")
        listOf("analog-input:-1/present-value", "analog-input:0/unknown", "1024:1/85", "0:1/85/-1").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(connection, listOf(DeviceAddress("bad", address))) }
        }
    }
}

private fun freePort(): Int = DatagramSocket(0, InetAddress.getLoopbackAddress()).use { it.localPort }

/** 在有界时间内重试绑定本机回环端口，直到端口被释放。 */
private fun rebindEventually(port: Int) {
    val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(10)
    var last: Exception? = null
    while (System.nanoTime() < deadline) {
        try {
            DatagramSocket(port, InetAddress.getLoopbackAddress()).use { rebound ->
                assertEquals(port, rebound.localPort)
                return
            }
        } catch (error: java.net.BindException) {
            last = error
            Thread.sleep(50)
        }
    }
    throw AssertionError("端口 $port 在超时后仍未释放", last)
}

private class BacnetFixture(val port: Int = freePort()) : AutoCloseable {
    private val network = IpNetworkBuilder().withLocalBindAddress("127.0.0.1").withPort(port)
        .withBroadcast("127.255.255.255", 8).build()
    private val local = LocalDevice(321, DefaultTransport(network))
    val temperature = AnalogInputObject(local, 0, "示例温度", -7.25f, EngineeringUnits.degreesCelsius, false)
    private var closed = false

    init {
        BinaryInputObject(local, 3, "示例开关", BinaryPV.active, false, Polarity.normal)
        local.initialize()
    }

    fun connection(timeoutMillis: Long = 2000) = DeviceConnection(
        "bacnet:udp://127.0.0.1:$port?local-address=127.0.0.1&local-device-id=1234", "bacnet", timeoutMillis)

    override fun close() {
        if (!closed) {
            closed = true
            local.terminate()
        }
    }
}
