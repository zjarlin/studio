package site.addzero.iot.fins

import kotlinx.coroutines.CancellationException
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
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class FinsDeviceIntegrationTest {
    private val client = FinsDeviceClients.create()
    private val temperature = DeviceAddress("temperature", "DM100:FLOAT32")

    @Test
    fun `TCP 与 UDP 使用标准内存读帧读取位和有符号无符号数值`() = runBlocking<Unit> {
        for (transport in listOf("tcp", "udp")) {
            FinsFixture(transport).use { server ->
                val session = client.connect(server.connection())
                try {
                    val readings = session.read(listOf(temperature,
                        DeviceAddress("signed", "DM200:INT16"), DeviceAddress("unsigned", "DM210:UINT16"),
                        DeviceAddress("signed32", "DM220:INT32"), DeviceAddress("unsigned32", "DM230:UINT32"),
                        DeviceAddress("double", "DM240:FLOAT64"), DeviceAddress("running", "CIO0.0:BOOL")))
                    assertEquals(listOf(12.5, -1234, 65535, -123456, 4_000_000_000L, -7.25, true), readings.map { it.value })
                    assertTrue(readings.all { it.quality == "OK" && it.sourceTimeMillis == null })
                    assertEquals("800002000100000a00010101820064000002", server.requests.first().hex())
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `低字在前只调整多字数值且不颠倒单字字节`() = runBlocking<Unit> {
        FinsFixture("tcp").use { server ->
            server.temperature = "00004148".bytes()
            val session = client.connect(server.connection(options = "word-order=low-first"))
            try {
                val readings = session.read(listOf(temperature, DeviceAddress("signed", "DM200:INT16")))
                assertEquals(listOf(12.5, -1234), readings.map { it.value })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `设备拒绝错误长度非有限数和非法位值返回坏质量空值且保留正常点`() = runBlocking<Unit> {
        FinsFixture("tcp").use { server ->
            val session = client.connect(server.connection())
            try {
                val values = session.read(listOf(DeviceAddress("denied", "DM900:UINT16"),
                    DeviceAddress("short", "DM901:FLOAT32"), DeviceAddress("nan", "DM902:FLOAT32"),
                    DeviceAddress("bit", "CIO1.0:BOOL"), temperature))
                assertEquals(listOf("FINS_ERROR", "INVALID_DATA", "INVALID_DATA", "INVALID_DATA", "OK"), values.map { it.quality })
                values.take(4).forEach { assertNull(it.value); assertFalse(it.error.isNullOrBlank()) }
                assertTrue(requireNotNull(values.first().error).contains("0x1103"))
                assertEquals(12.5, values.last().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `错误事务节点命令和超大帧均拒绝并关闭会话`() = runBlocking<Unit> {
        for (fault in listOf("sid", "node", "command", "length", "tcp-error", "truncated")) {
            FinsFixture("tcp").use { server ->
                val session = client.connect(server.connection())
                server.fault = fault
                try {
                    assertThrows(IOException::class.java, {
                        runBlocking { session.read(listOf(temperature)) }
                    }, fault)
                    assertThrows(IllegalStateException::class.java) {
                        runBlocking { session.read(listOf(temperature)) }
                    }
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `UDP 丢弃旧事务后接收当前响应`() = runBlocking<Unit> {
        FinsFixture("udp").use { server ->
            server.fault = "stale-udp"
            val session = client.connect(server.connection())
            try {
                assertEquals(12.5, session.read(listOf(temperature)).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `本地超时是普通异常而外部取消保持取消语义`() = runBlocking<Unit> {
        DatagramSocket(0, InetAddress.getLoopbackAddress()).use { silent ->
            val connection = DeviceConnection("fins:udp://127.0.0.1:${silent.localPort}", "fins", 500)
            val session = client.connect(connection)
            try {
                val error = assertThrows(Exception::class.java) { runBlocking { session.read(listOf(temperature)) } }
                assertFalse(error is CancellationException)
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(temperature)) } }
            } finally {
                session.close()
            }
            val cancellable = client.connect(connection.copy(timeoutMillis = 5000))
            try {
                assertThrows(TimeoutCancellationException::class.java) {
                    runBlocking { withTimeout(100) { cancellable.read(listOf(temperature)) } }
                }
            } finally {
                cancellable.close()
            }
        }
    }

    @Test
    fun `关闭会话立即解除阻塞读取`() = runBlocking<Unit> {
        DatagramSocket(0, InetAddress.getLoopbackAddress()).use { silent ->
            val session = client.connect(DeviceConnection("fins:udp://127.0.0.1:${silent.localPort}", "fins", 5000))
            val waiting = async { runCatching { session.read(listOf(temperature)) } }
            delay(100)
            session.close()
            assertTrue(withTimeout(1000) { waiting.await() }.isFailure)
        }
    }

    @Test
    fun `断线后新会话在原端口读取恢复后的新值`() = runBlocking<Unit> {
        val server = FinsFixture("tcp")
        val port = server.port
        val session = client.connect(server.connection())
        try {
            assertEquals(12.5, session.read(listOf(temperature)).single().value)
            server.close()
            assertThrows(IOException::class.java) { runBlocking { session.read(listOf(temperature)) } }
            FinsFixture("tcp", port).use { restored ->
                restored.temperature = "41ae0000".bytes()
                val recovered = client.connect(restored.connection())
                try {
                    assertEquals(21.75, recovered.read(listOf(temperature)).single().value)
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
    fun `轮询观察返回初值和变化且并发读取按事务隔离`() = runBlocking<Unit> {
        FinsFixture("tcp").use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(3000) { session.observe(listOf(temperature), 100).take(2).toList() } }
                delay(250)
                server.temperature = "41180000".bytes()
                val values = observed.await()
                assertEquals(listOf(12.5, 9.5), values.map { it.value })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
                val readers = (1..8).map { async { session.read(listOf(temperature)).single().value } }
                assertEquals(List(8) { 9.5 }, readers.map { it.await() })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `离线配置与目录拒绝无效地址和未实现能力`() {
        val protocol = client.protocols().single()
        assertEquals(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), protocol.operations)
        assertFalse(protocol.subscriptionBased)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(temperature))
        listOf("fins:udp://127.0.0.1?source-node=0", "fins:tcp://127.0.0.1:0", "fins:tcp://127.0.0.1/path",
            "fins:tcp://127.0.0.1?source-node=1&source-node=2", "fins:tcp://127.0.0.1?word-order=unknown",
            "fins:udp://127.0.0.1?source-node=1", "fins:tcp://127.0.0.1?unknown=1").forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        val connection = DeviceConnection("fins:tcp://127.0.0.1")
        listOf("DM65535:FLOAT32", "DM0:BOOL", "CIO0.16:BOOL", "CIO0.0:UINT16", "EM0:UINT16", "DM-1:UINT16").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(connection, listOf(DeviceAddress("bad", address))) }
        }
    }
}

/** 固定标准帧和字节向量，独立于生产模块的地址与编解码实现。 */
private class FinsFixture(private val transport: String, requestedPort: Int = 0) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val clients = ConcurrentLinkedQueue<Socket>()
    private val tcp = if (transport == "tcp") ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) } else null
    private val udp = if (transport == "udp") DatagramSocket(requestedPort, InetAddress.getLoopbackAddress()) else null
    val port = tcp?.localPort ?: requireNotNull(udp).localPort
    val requests = ConcurrentLinkedQueue<ByteArray>()
    @Volatile var temperature = "41480000".bytes()
    @Volatile var fault = ""

    init {
        executor.execute {
            try {
                if (transport == "tcp") serveTcp() else serveUdp()
            } catch (error: Throwable) {
                val expectedDisconnect = fault in setOf("sid", "node", "command", "length", "tcp-error", "truncated") && error is IOException
                if (!closed.get() && !expectedDisconnect) {
                    failures.add(error)
                }
            }
        }
    }

    fun connection(options: String = "") = DeviceConnection("fins:$transport://127.0.0.1:$port" +
        if (options.isEmpty()) "" else "?$options", "fins", 2000)

    private fun serveTcp() {
        val socket = requireNotNull(tcp).accept()
        clients.add(socket)
        socket.use {
            val input = DataInputStream(socket.getInputStream())
            assertEquals("46494e530000000c000000000000000000000000", input.readNBytes(20).hex())
            socket.getOutputStream().write("46494e530000001000000001000000000000000a00000001".bytes())
            while (!closed.get()) {
                val header = input.readNBytes(8)
                if (header.isEmpty()) return
                assertEquals(0x46494e53, ByteBuffer.wrap(header).int)
                val size = ByteBuffer.wrap(header, 4, 4).int
                val packet = input.readNBytes(size)
                assertEquals("0000000200000000", packet.copyOfRange(0, 8).hex())
                val response = reply(packet.copyOfRange(8, packet.size))
                val frame = ByteBuffer.allocate(16 + response.size).putInt(0x46494e53).putInt(8 + response.size)
                    .putInt(2).putInt(if (fault == "tcp-error") 0x21 else 0).put(response).array()
                if (fault == "length") ByteBuffer.wrap(frame, 4, 4).putInt(1_000_000)
                if (fault == "truncated") {
                    socket.getOutputStream().write(frame.copyOf(11))
                    return
                }
                frame.asList().chunked(3).forEach { socket.getOutputStream().write(it.toByteArray()) }
            }
        }
    }

    private fun serveUdp() {
        val socket = requireNotNull(udp)
        while (!closed.get()) {
            val incoming = DatagramPacket(ByteArray(256), 256)
            socket.receive(incoming)
            val response = reply(incoming.data.copyOf(incoming.length))
            if (fault == "stale-udp") {
                val old = response.copyOf()
                old[9] = (old[9] - 1).toByte()
                socket.send(DatagramPacket(old, old.size, incoming.socketAddress))
            }
            socket.send(DatagramPacket(response, response.size, incoming.socketAddress))
        }
    }

    private fun reply(request: ByteArray): ByteArray {
        requests.add(request)
        assertEquals(18, request.size)
        assertEquals("800002000100000a00", request.copyOfRange(0, 9).hex())
        assertEquals("0101", request.copyOfRange(10, 12).hex())
        val word = ByteBuffer.wrap(request, 13, 2).short.toInt() and 0xffff
        val data = when (word) {
            0 -> "01".bytes()
            1 -> "02".bytes()
            100 -> temperature
            200 -> "fb2e".bytes()
            210 -> "ffff".bytes()
            220 -> "fffe1dc0".bytes()
            230 -> "ee6b2800".bytes()
            240 -> "c01d000000000000".bytes()
            900 -> byteArrayOf()
            901 -> "00".bytes()
            902 -> "7fc00000".bytes()
            else -> error("未预期的测试地址 $word")
        }
        val header = "c00002000a00000100000101".bytes()
        header[9] = if (fault == "sid") (request[9] + 1).toByte() else request[9]
        if (fault == "node") header[4] = 9
        if (fault == "command") header[11] = 2
        val code = if (word == 900) "1103".bytes() else "0000".bytes()
        return header + code + data
    }

    override fun close() {
        if (closed.compareAndSet(false, true)) {
            tcp?.close()
            udp?.close()
            clients.forEach { it.close() }
            executor.shutdownNow()
            assertTrue(executor.awaitTermination(2, TimeUnit.SECONDS))
            failures.firstOrNull()?.let { throw AssertionError("模拟端失败", it) }
        }
    }
}

private fun String.bytes(): ByteArray = chunked(2).map { it.toInt(16).toByte() }.toByteArray()
private fun ByteArray.hex(): String = joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
