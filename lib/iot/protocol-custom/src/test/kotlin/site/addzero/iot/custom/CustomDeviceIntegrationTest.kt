package site.addzero.iot.custom

import kotlinx.coroutines.CancellationException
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
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 独立构造的固定字节帧与真实 TCP/UDP 服务，不调用生产解码器生成预期。
 *
 * 帧语义与 ProtoForge 自定义帧模拟器一致：raw 模式一次请求返回全部点位按模板顺序的
 * 大端字节流；字段位置与类型由配置给出，模拟器本身不发送任何偏移信息。
 */
class CustomDeviceIntegrationTest {
    private val client = CustomDeviceClients.create()

    @Test
    fun `按偏移与类型解码大端字段`() {
        // 23.5f=41BC0000、55.25f=425D0000、1013.75f=447D7000
        val payload = byteArrayOf(0x41, 0xbc.toByte(), 0x00, 0x00, 0x42, 0x5d, 0x00, 0x00,
            0x44, 0x7d, 0x70, 0x00)
        assertEquals(23.5, CustomField.parse("0:FLOAT32").type.decode(payload.copyOfRange(0, 4), ByteOrder.BIG_ENDIAN))
        assertEquals(55.25f.toDouble(), CustomField.parse("4:FLOAT32").type.decode(payload.copyOfRange(4, 8), ByteOrder.BIG_ENDIAN))
        assertEquals(1013.75, CustomField.parse("8:FLOAT32").type.decode(payload.copyOfRange(8, 12), ByteOrder.BIG_ENDIAN))
        // 同一字节在不同类型下的解释必须由配置决定，而不是猜测。
        assertEquals(16828, CustomField.parse("0:UINT16").type.decode(payload.copyOfRange(0, 2), ByteOrder.BIG_ENDIAN))
        assertEquals(48193, CustomField.parse("0:UINT16").type.decode(payload.copyOfRange(0, 2), ByteOrder.LITTLE_ENDIAN))
    }

    @Test
    fun `位置与类型语法非法时拒绝`() {
        listOf("", "0", "abc:FLOAT32", "0:NOPE", "-1:UINT16", "70000:UINT16").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) { CustomField.parse(address) }
        }
        // 连字符位置也可以，但必须是合法偏移。
        assertEquals(16, CustomField.parse("0x10:UINT16").offset)
    }

    @Test
    fun `TCP 实读多字段并确认请求字节`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("temperature", "0:FLOAT32"),
                    DeviceAddress("humidity", "4:FLOAT32"),
                    DeviceAddress("pressure", "8:FLOAT32"),
                ))
                assertEquals(listOf(23.5, 55.25, 1013.75), readings.map { it.value })
                assertTrue(readings.all { it.quality == "OK" && it.sourceTimeMillis == null })
                assertEquals(listOf("010203"), server.requests.map { it.joinToString("") { b -> "%02x".format(b) } })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `小端字段序按配置解码`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            server.payload = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(123456).array()
            val session = client.connect(server.connection(byteOrder = "little-endian"))
            try {
                // UINT32 用 Long 表示无符号范围。
                assertEquals(123456L, session.read(listOf(DeviceAddress("counter", "0:UINT32"))).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `响应长度不足的字段返回坏质量且不影响其它字段`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            // 只返回 4 字节，声明在偏移 8 的字段读不到。
            server.payload = byteArrayOf(0x41, 0xbc.toByte(), 0x00, 0x00)
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("temperature", "0:FLOAT32"),
                    DeviceAddress("pressure", "8:FLOAT32"),
                ))
                assertEquals(listOf("OK", "INVALID_DATA"), readings.map { it.quality })
                assertEquals(23.5, readings[0].value)
                assertNull(readings[1].value)
                assertTrue(requireNotNull(readings[1].error).contains("响应只有 4 字节"))
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `非有限数与非法布尔返回坏质量空值`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            server.payload = byteArrayOf(0x7f, 0xc0.toByte(), 0x00, 0x00, 0x02)
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("nan", "0:FLOAT32"),
                    DeviceAddress("flag", "4:BOOL"),
                ))
                assertEquals(listOf("INVALID_DATA", "INVALID_DATA"), readings.map { it.quality })
                assertTrue(readings.all { it.value == null && !it.error.isNullOrBlank() })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `delimiter 模式按帧尾切分响应`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            server.delimiterMode = true
            server.payload = byteArrayOf(0x41, 0xbc.toByte(), 0x00, 0x00, 0x0d, 0x0a)
            val session = client.connect(server.connection(delimiter = "0D0A", frameMode = "delimiter"))
            try {
                assertEquals(23.5, session.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `UDP 实读多字段`() = runBlocking<Unit> {
        CustomUdpFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("temperature", "0:FLOAT32"),
                    DeviceAddress("flag", "4:BOOL"),
                ))
                assertEquals(listOf(23.5, true), readings.map { it.value })
                assertEquals(listOf("01"), server.requests.map { it.joinToString("") { b -> "%02x".format(b) } })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `并发读取按请求串行且互不串帧`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readers = (1..8).map { async { session.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))).single().value } }
                assertEquals(List(8) { 23.5 }, readers.map { it.await() })
                assertEquals(8, server.requests.size)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `本地超时是普通异常而关闭会话解除阻塞`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val connection = DeviceConnection("custom:tcp://127.0.0.1:${silent.localPort}?request=01", "custom-tcp", 500)
            val session = client.connect(connection)
            try {
                val error = assertThrows(Exception::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))) }
                }
                assertFalse(error is CancellationException)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `轮询观察返回初值与变化`() = runBlocking<Unit> {
        CustomTcpFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(5000) { session.observe(listOf(DeviceAddress("temperature", "0:FLOAT32")), 100).take(2).toList() } }
                delay(300)
                server.payload = byteArrayOf(0x42, 0x20.toByte(), 0x00, 0x00)
                val values = observed.await()
                assertEquals(listOf(23.5, 40.0), values.map { it.value })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `断线后新会话在原端口读取恢复后的新值`() = runBlocking<Unit> {
        val server = CustomTcpFixture()
        val port = server.port
        val session = client.connect(server.connection())
        try {
            assertEquals(23.5, session.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))).single().value)
            server.close()
            assertThrows(IOException::class.java) {
                runBlocking { session.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))) }
            }
            CustomTcpFixture(port).use { restored ->
                restored.payload = byteArrayOf(0x41, 0x20.toByte(), 0x00, 0x00)
                val recovered = client.connect(restored.connection())
                try {
                    assertEquals(10.0, recovered.read(listOf(DeviceAddress("temperature", "0:FLOAT32"))).single().value)
                } finally {
                    recovered.close()
                }
            }
        } finally {
            session.close()
            server.close()
        }
    }

    @Test
    fun `离线目录与配置校验拒绝无效连接`() {
        val protocols = client.protocols()
        assertEquals(setOf("custom-tcp", "custom-udp"), protocols.map { it.code }.toSet())
        assertTrue(protocols.all { it.operations == setOf(DeviceOperation.READ, DeviceOperation.OBSERVE) })
        client.validate(DeviceConnection("custom:tcp://127.0.0.1:38000?request=01"), listOf(DeviceAddress("t", "0:FLOAT32")))
        listOf(
            "custom:tcp://127.0.0.1",                    // 缺端口
            "custom:tcp://127.0.0.1:38000?request=",     // 空请求
            "custom:tcp://127.0.0.1:38000?request=0",    // 奇数长度
            "custom:tcp://127.0.0.1:38000?request=ZZ",   // 非十六进制
            "custom:tcp://127.0.0.1:38000?request=01&frame-mode=nope",
            "custom:tcp://127.0.0.1:38000?request=01&frame-mode=delimiter", // 缺 delimiter
            "custom:tcp://127.0.0.1:38000?request=01&byte-order=nope",
            "custom:tcp://127.0.0.1:38000?request=01&unknown=1",
            "custom:udp://127.0.0.1:38001?request=01&frame-mode=delimiter",
        ).forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        assertThrows(IllegalArgumentException::class.java) {
            client.validate(DeviceConnection("custom:tcp://127.0.0.1:38000?request=01"), listOf(DeviceAddress("t", "5")))
        }
    }
}

/** 独立最小 TCP 服务：raw 模式返回固定字节；delimiter 模式追加帧尾。 */
private class CustomTcpFixture(requestedPort: Int = 0) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) }
    private val accepted = ConcurrentLinkedQueue<Socket>()
    val port: Int get() = server.localPort
    val requests = ConcurrentLinkedQueue<ByteArray>()
    @Volatile var payload = byteArrayOf(0x41, 0xbc.toByte(), 0x00, 0x00, 0x42, 0x5d, 0x00, 0x00,
        0x44, 0x7d, 0x70, 0x00)
    @Volatile var delimiterMode = false

    init {
        executor.execute {
            try {
                server.accept().use { socket ->
                    accepted.add(socket)
                    serve(socket)
                }
            } catch (error: Throwable) {
                if (!closed.get()) failures.add(error)
            }
        }
    }

    fun connection(byteOrder: String = "big-endian", delimiter: String? = null, frameMode: String = "raw") =
        DeviceConnection("custom:tcp://127.0.0.1:$port?request=01-02-03&frame-mode=$frameMode&byte-order=$byteOrder" +
            (delimiter?.let { "&delimiter=$it" } ?: ""), "custom-tcp", 2000)

    private fun serve(socket: Socket) {
        val input = socket.getInputStream()
        val output = socket.getOutputStream()
        val buffer = ByteArray(4096)
        while (!closed.get()) {
            val read = input.read(buffer)
            if (read <= 0) return
            requests.add(buffer.copyOf(read))
            output.write(if (delimiterMode) payload.copyOf(payload.size - 2) + byteArrayOf(0x0d, 0x0a) else payload)
            output.flush()
        }
    }

    override fun close() {
        if (closed.compareAndSet(false, true)) {
            accepted.forEach { runCatching { it.close() } }
            runCatching { server.close() }
            executor.shutdownNow()
            executor.awaitTermination(2, TimeUnit.SECONDS)
            failures.poll()?.let { throw AssertionError("服务端出现非预期错误", it) }
        }
    }
}

/** 独立最小 UDP 服务：每个数据报按固定字节应答。 */
private class CustomUdpFixture : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newSingleThreadExecutor()
    private val socket = DatagramSocket(0, InetAddress.getLoopbackAddress())
    val port: Int get() = socket.localPort
    val requests = ConcurrentLinkedQueue<ByteArray>()
    @Volatile var payload = byteArrayOf(0x41, 0xbc.toByte(), 0x00, 0x00, 0x01)

    init {
        executor.execute {
            try {
                val buffer = ByteArray(4096)
                while (!closed.get()) {
                    val packet = DatagramPacket(buffer, buffer.size)
                    socket.receive(packet)
                    requests.add(buffer.copyOf(packet.length))
                    socket.send(DatagramPacket(payload, payload.size, packet.address, packet.port))
                }
            } catch (error: Throwable) {
                if (!closed.get()) throw error
            }
        }
    }

    fun connection() = DeviceConnection("custom:udp://127.0.0.1:$port?request=01&byte-order=big-endian", "custom-udp", 2000)

    override fun close() {
        if (closed.compareAndSet(false, true)) {
            runCatching { socket.close() }
            executor.shutdownNow()
            executor.awaitTermination(2, TimeUnit.SECONDS)
        }
    }
}
