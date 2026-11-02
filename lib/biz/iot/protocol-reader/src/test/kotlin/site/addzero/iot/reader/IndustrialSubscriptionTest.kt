package site.addzero.iot.reader

import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.cancelAndJoin
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread

class IndustrialSubscriptionTest {
    @Test
    fun `IEC104 原生订阅映射属性键质量和变化并支持取消后重新订阅`() = runBlocking {
        Iec104Fixture().use { station ->
            val client = DeviceClients.create()
            val descriptor = client.protocols().single { it.code == "iec-60870-5-104" }
            assertTrue(descriptor.subscriptionBased)
            assertEquals(setOf(DeviceOperation.OBSERVE), descriptor.operations)
            assertFalse(DeviceReaders.create().protocols().any { it.code == descriptor.code })
            val session = client.connect(DeviceConnection(station.connectionString))
            try {
                assertEquals(setOf(DeviceOperation.OBSERVE), session.capabilities)
                val values = Channel<DeviceObservation>(Channel.UNLIMITED)
                val observer = launch {
                    session.observe(listOf(DeviceAddress("temperature", "1/0/161.15.0"), DeviceAddress("alarm", "1/4003")))
                        .collect { values.send(it) }
                }
                suspend fun receive(predicate: (DeviceObservation) -> Boolean) = withTimeout(5000) {
                    var value = values.receive()
                    while (!predicate(value)) value = values.receive()
                    value
                }
                val temperature = receive { it.key == "temperature" }
                assertEquals(121.25, (temperature.value as Number).toDouble(), 0.001)
                assertTrue(temperature.initial)
                assertEquals(ObservationSource.NATIVE_CHANGE, temperature.source)
                assertNotNull(temperature.sourceTimeMillis)
                val alarm = receive { it.key == "alarm" }
                assertEquals(true, alarm.value)
                assertTrue(alarm.initial)

                station.temperature = 222.5f
                station.alarm = false
                val changed = receive { it.key == "temperature" && it.value == 222.5f }
                assertFalse(changed.initial)
                assertEquals(false, receive { it.key == "alarm" && it.value == false }.value)

                station.quality = 0x80
                val invalid = receive { it.key == "temperature" && it.quality == "INVALID_DATA" }
                assertNull(invalid.value)
                station.quality = 0x40
                assertNull(receive { it.key == "temperature" && it.quality == "STALE_DATA" }.value)
                observer.cancelAndJoin()

                station.quality = 0
                station.temperature = 333.25f
                val restarted = withTimeout(5000) {
                    session.observe(listOf(DeviceAddress("newProperty", "1/4001"))).first()
                }
                assertEquals("newProperty", restarted.key)
                assertEquals(333.25f, restarted.value)
                assertTrue(restarted.initial)
            } finally { session.close() }
        }
    }

    @Test
    fun `IEC104 断线终止观察而不是保持旧值在线`() = runBlocking {
        Iec104Fixture().use { station ->
            val session = DeviceClients.create().connect(DeviceConnection(station.connectionString))
            try {
                val ready = Channel<Unit>(1)
                val observer = async {
                    runCatching {
                        session.observe(listOf(DeviceAddress("temperature", "1/4001"))).collect { ready.trySend(Unit) }
                    }.exceptionOrNull()
                }
                withTimeout(5000) { ready.receive() }
                station.disconnect()
                assertNotNull(withTimeout(5000) { observer.await() })
            } finally { session.close() }
        }
    }

    @Test
    fun `关闭 IEC104 会话会释放仍在收集的订阅`() = runBlocking {
        Iec104Fixture().use { station ->
            val session = DeviceClients.create().connect(DeviceConnection(station.connectionString))
            val ready = Channel<Unit>(1)
            val observer = async {
                runCatching {
                    session.observe(listOf(DeviceAddress("temperature", "1/4001"))).collect { ready.trySend(Unit) }
                }.exceptionOrNull()
            }
            withTimeout(5000) { ready.receive() }
            session.close()
            assertNotNull(withTimeout(5000) { observer.await() })
        }
    }
}

// 测试受控站发送真实 APCI/ASDU，覆盖 SDK 解码、回调与连接生命周期。
private class Iec104Fixture : AutoCloseable {
    private val listener = ServerSocket(0)
    val connectionString = "iec-60870-5-104://127.0.0.1:${listener.localPort}"
    @Volatile private var socket: Socket? = null
    @Volatile private var started = false
    @Volatile private var stopped = false
    @Volatile var temperature = 121.25f
    @Volatile var alarm = true
    @Volatile var quality = 0
    private val outputLock = Any()
    private var sequence = 0
    private val worker = thread(isDaemon = true, name = "iec104-test-handshake") {
        try {
            listener.accept().use { client ->
                socket = client
                val input = client.getInputStream()
                while (!stopped) {
                    if (input.read() != 0x68) break
                    val length = input.read()
                    if (length < 4) break
                    val control = input.readNBytes(length)
                    if (control.size != length) break
                    when (control[0].toInt() and 255) {
                        0x43 -> send(byteArrayOf(0x83.toByte(), 0, 0, 0))
                        0x07 -> { send(byteArrayOf(0x0b, 0, 0, 0)); started = true }
                        0x13 -> send(byteArrayOf(0x23, 0, 0, 0))
                    }
                }
            }
        } catch (_: SocketException) {
            // 测试取消或断线时关闭 socket 属于预期行为。
        }
    }
    private val sender = thread(isDaemon = true, name = "iec104-test-telemetry") {
        try {
            while (!stopped) {
                if (started) {
                    val real = ByteBuffer.allocate(5).order(ByteOrder.LITTLE_ENDIAN).putFloat(temperature).put(quality.toByte()).array()
                    sendInformation(13, 4001, real)
                    sendInformation(1, 4003, byteArrayOf(if (alarm) 1 else 0))
                    sendInformation(1, 4002, byteArrayOf(1))
                }
                Thread.sleep(50)
            }
        } catch (_: SocketException) {
            // 主动断开设备后，发送线程也应退出。
        }
    }

    private fun sendInformation(type: Int, address: Int, payload: ByteArray) {
        val control = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putShort((sequence++ shl 1).toShort()).putShort(0).array()
        val asdu = byteArrayOf(type.toByte(), 1, 3, 0, 1, 0, address.toByte(), (address ushr 8).toByte(), (address ushr 16).toByte())
        send(control + asdu + payload)
    }

    private fun send(payload: ByteArray) = synchronized(outputLock) {
        val output = requireNotNull(socket).getOutputStream()
        output.write(byteArrayOf(0x68, payload.size.toByte()) + payload)
        output.flush()
    }

    fun disconnect() { socket?.close() }
    override fun close() {
        stopped = true
        disconnect()
        listener.close()
        worker.join(1000)
        sender.join(1000)
    }
}
