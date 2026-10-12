package site.addzero.iot.mtsics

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
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 独立构造的 MT-SICS 固定帧与真实 TCP 服务，不调用生产解析器生成预期。
 *
 * 帧格式与三个独立实现交叉核对：Atlantis-Software/mt-sics（MIT）、
 * bas-dehaan/MT-SICS（Apache-2.0）、mdcurt/mt-sics-emulator（MIT）。
 */
class MtsicsDeviceIntegrationTest {
    private val client = MtsicsDeviceClients.create()

    @Test
    fun `解析标准称重响应与状态`() {
        val stable = MtsicsFrame.decode("SI S      12.50 kg\r\n")
        assertEquals("SI", stable.command)
        assertEquals(12.5, stable.value)
        assertEquals("kg", stable.unit)
        assertEquals(true, stable.stable)

        val dynamic = MtsicsFrame.decode("SI D       7.25 kg\r\n")
        assertEquals(false, dynamic.stable)
        assertEquals(7.25, dynamic.value)

        assertTrue(MtsicsFrame.decode("SI +\r\n").overrange)
        assertTrue(MtsicsFrame.decode("SI -\r\n").underrange)
        assertTrue(MtsicsFrame.decode("T A\r\n").acknowledged)
        assertTrue(MtsicsFrame.decode("Z I\r\n").rejected)
        assertTrue(MtsicsFrame.decode("ES\r\n").syntaxError)
    }

    @Test
    fun `拒绝不完整或非法响应`() {
        assertThrows(IllegalArgumentException::class.java) { MtsicsFrame.decode("SI S 1.0 kg") }
        assertThrows(IllegalArgumentException::class.java) { MtsicsFrame.decode("SI X 1.0 kg\r\n") }
        assertThrows(IllegalArgumentException::class.java) { MtsicsFrame.decode("SI S abc kg\r\n") }
        assertThrows(IllegalArgumentException::class.java) { MtsicsFrame.decode("SI\r\n") }
    }

    @Test
    fun `读取净重与终端状态且只发送只读命令`() = runBlocking<Unit> {
        MtsicsFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("net", "net"),
                    DeviceAddress("stable", "stable"),
                    DeviceAddress("zero", "zero"),
                    DeviceAddress("range", "range"),
                ))
                assertEquals(listOf(12.345, true, false, 0), readings.map { it.value })
                assertTrue(readings.all { it.quality == "OK" })
                // 一轮只发一条 S；绝不能出现会执行去皮的 T。
                assertEquals(listOf("S"), server.commands.toList())
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `不可只读的皮重与毛重点位被拒绝`() {
        val connection = DeviceConnection("mtsics:tcp://127.0.0.1:1701")
        listOf("tare", "gross", "tare_weight", "gross_weight").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(connection, listOf(DeviceAddress("bad", address)))
            }
        }
    }

    @Test
    fun `动态读数报告不稳定状态`() = runBlocking<Unit> {
        MtsicsFixture().use { server ->
            server.stable = false
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(DeviceAddress("stable", "stable"), DeviceAddress("net", "net")))
                assertEquals(listOf(false, 12.345), readings.map { it.value })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `超载与欠载暴露量程状态`() = runBlocking<Unit> {
        for ((status, expected) in listOf("+" to 1, "-" to -1)) {
            MtsicsFixture().use { server ->
                server.weightStatus = status
                val session = client.connect(server.connection())
                try {
                    val readings = session.read(listOf(DeviceAddress("range", "range"), DeviceAddress("net", "net")))
                    assertEquals(expected, readings[0].value)
                    assertEquals("MTSICS_ERROR", readings[1].quality)
                    assertNull(readings[1].value)
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `语法错误与拒绝响应抛出异常并关闭会话`() = runBlocking<Unit> {
        for (response in listOf("ES", "S I")) {
            MtsicsFixture().use { server ->
                server.forceResponse = response
                val session = client.connect(server.connection())
                try {
                    assertThrows(IOException::class.java) {
                        runBlocking { session.read(listOf(DeviceAddress("net", "net"))) }
                    }
                    assertThrows(IllegalStateException::class.java) {
                        runBlocking { session.read(listOf(DeviceAddress("net", "net"))) }
                    }
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `并发读取按请求串行且互不串帧`() = runBlocking<Unit> {
        MtsicsFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readers = (1..8).map { async { session.read(listOf(DeviceAddress("net", "net"))).single().value } }
                assertEquals(List(8) { 12.345 }, readers.map { it.await() })
                // 每轮只发一条 S，没有多余命令。
                assertEquals(8, server.commands.size)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `本地超时是普通异常而外部取消保持取消语义`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val connection = DeviceConnection("mtsics:tcp://127.0.0.1:${silent.localPort}", "mtsics", 500)
            val session = client.connect(connection)
            try {
                val error = assertThrows(Exception::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("net", "net"))) }
                }
                assertFalse(error is CancellationException)
                assertThrows(IllegalStateException::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("net", "net"))) }
                }
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `关闭会话立即解除阻塞读取`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val session = client.connect(DeviceConnection("mtsics:tcp://127.0.0.1:${silent.localPort}", "mtsics", 5000))
            val waiting = async { runCatching { session.read(listOf(DeviceAddress("net", "net"))) } }
            delay(150)
            session.close()
            assertTrue(withTimeout(2000) { waiting.await() }.isFailure)
        }
    }

    @Test
    fun `轮询观察返回初值与变化`() = runBlocking<Unit> {
        MtsicsFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(5000) { session.observe(listOf(DeviceAddress("net", "net")), 100).take(2).toList() } }
                delay(300)
                server.weight = 7.5
                val values = observed.await()
                assertEquals(listOf(12.345, 7.5), values.map { it.value })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `断线后新会话在原端口读取恢复后的新值`() = runBlocking<Unit> {
        val server = MtsicsFixture()
        val port = server.port
        val session = client.connect(server.connection())
        try {
            assertEquals(12.345, session.read(listOf(DeviceAddress("net", "net"))).single().value)
            server.close()
            assertThrows(IOException::class.java) {
                runBlocking { session.read(listOf(DeviceAddress("net", "net"))) }
            }
            MtsicsFixture(port).use { restored ->
                restored.weight = 3.25
                val recovered = client.connect(restored.connection())
                try {
                    assertEquals(3.25, recovered.read(listOf(DeviceAddress("net", "net"))).single().value)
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
    fun `离线配置与目录拒绝无效地址和未实现能力`() {
        val protocol = client.protocols().single()
        assertEquals(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), protocol.operations)
        assertFalse(protocol.subscriptionBased)
        assertEquals("mtsics", protocol.driverId)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(DeviceAddress("net", "net")))
        listOf("mtsics:udp://127.0.0.1:1701", "mtsics:tcp://127.0.0.1:0", "mtsics:tcp://127.0.0.1:1701/path",
            "mtsics:tcp://127.0.0.1:1701?unit=kg").forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        val connection = DeviceConnection("mtsics:tcp://127.0.0.1:1701")
        listOf("weight", "net_weight", "unknown", "S", "tare", "gross").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(connection, listOf(DeviceAddress("bad", address)))
            }
        }
    }
}

/** 独立最小 MT-SICS 终端：按标准帧应答，不引用生产解析器。 */
private class MtsicsFixture(requestedPort: Int = 0) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) }
    private val accepted = ConcurrentLinkedQueue<Socket>()
    val port: Int get() = server.localPort
    val commands = ConcurrentLinkedQueue<String>()
    @Volatile var weight = 12.345
    @Volatile var tare = 2.5
    @Volatile var stable = true
    @Volatile var weightStatus = ""
    @Volatile var forceResponse: String? = null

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

    fun connection() = DeviceConnection("mtsics:tcp://127.0.0.1:$port", "mtsics", 2000)

    private fun serve(socket: Socket) {
        val input = socket.getInputStream().bufferedReader(Charsets.US_ASCII)
        val output = socket.getOutputStream()
        while (!closed.get()) {
            val line = input.readLine() ?: return
            commands.add(line.trim())
            output.write(reply(line.trim()).toByteArray(Charsets.US_ASCII))
            output.flush()
        }
    }

    private fun reply(command: String): String {
        forceResponse?.let { return it + "\r\n" }
        return when (command.uppercase()) {
            "S", "SI" -> if (weightStatus.isNotEmpty()) {
                "${command.uppercase()} $weightStatus\r\n"
            } else {
                val status = if (stable) "S" else "D"
                "${command.uppercase()} $status ${format(weight)} kg\r\n"
            }
            "T", "TI" -> "T S ${format(tare)} kg\r\n"
            else -> "ES\r\n"
        }
    }

    /** MT-SICS 重量字段：10 字符右对齐，三位小数。 */
    private fun format(value: Double) = "%10.3f".format(value)

    override fun close() {
        if (closed.compareAndSet(false, true)) {
            accepted.forEach { runCatching { it.close() } }
            runCatching { server.close() }
            executor.shutdownNow()
            executor.awaitTermination(2, TimeUnit.SECONDS)
            val failure = failures.poll()
            if (failure != null) {
                throw AssertionError("服务端出现非预期错误", failure)
            }
        }
    }
}
