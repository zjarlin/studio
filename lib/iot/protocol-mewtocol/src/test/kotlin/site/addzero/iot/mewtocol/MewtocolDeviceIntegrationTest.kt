package site.addzero.iot.mewtocol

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
 * 独立构造的 MEWTOCOL 固定帧与真实 TCP 服务，不调用生产编码器生成预期。
 *
 * 帧格式与参考实现 hiroeorz/mewtocol-go（MIT）及 OpenLogics/MewtocolNet（GPL-3.0）一致：
 * `%<站号>#<命令体><BCC>CR`，BCC 覆盖含首个 '%' 的整段载荷，字数据低字节在前，
 * 成功响应回显命令前两个字符（RDD→$RD，RCS→$RC），失败响应为 `%<站号>!<错误码><BCC>CR`。
 */
class MewtocolDeviceIntegrationTest {
    private val client = MewtocolDeviceClients.create()

    @Test
    fun `BCC 与参考实现公开向量一致`() {
        // mewtocol-go README 的请求向量：RCS X0 的 BCC 为 1D（异或包含首个 '%'）。
        assertEquals("1D", MewtocolFrame.bcc("%01#RCSX0000"))
        // 同一实现的响应向量：%01$RC0 的 BCC 为 21。
        assertEquals("21", MewtocolFrame.bcc("%01\$RC0"))
        // MewtocolNet 的 WCS 帧构造 `%01#WCSY00001` 同样只把校验位加在末尾。
        assertEquals("28", MewtocolFrame.bcc("%01#WCSY00001"))
    }

    @Test
    fun `读取字区与触点并合并同区连续请求`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("counter", "DT0:UINT16"),
                    DeviceAddress("setpoint", "DT10:INT16"),
                    DeviceAddress("temperature", "DT20:FLOAT32"),
                    DeviceAddress("recipe", "LD5:UINT16"),
                    DeviceAddress("run_flag", "R0:BOOL"),
                ))
                assertEquals(listOf(1234, -25, 42.5, 7, true), readings.map { it.value })
                assertTrue(readings.all { it.quality == "OK" && it.sourceTimeMillis == null })
                // DT0..DT21 合并为一次 RDD；LD5 单独一次；R0 触点一次 RCS。
                assertEquals(
                    listOf("%01#RDD0000000021", "%01#RDL0000500005", "%01#RCSR0000"),
                    server.requests.map { it.removeSuffix("\r").dropLast(2) },
                )
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `无符号三十二位按低字在低地址解析`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            // 4_000_000_000 = 0xEE6B2800：低字 0x2800 在 DT100，高字 0xEE6B 在 DT101。
            server.words.getValue("D")[100] = 0x2800
            server.words.getValue("D")[101] = 0xee6b
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(DeviceAddress("big", "DT100:UINT32")))
                assertEquals(4_000_000_000L, readings.single().value)
                assertEquals("%01#RDD0010000101", server.requests.last().removeSuffix("\r").dropLast(2))
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `PLC 错误响应抛出异常并关闭会话`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            server.errorCode = "21"
            val session = client.connect(server.connection())
            try {
                val error = assertThrows(IOException::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) }
                }
                assertTrue(requireNotNull(error.message).contains("21"), error.message)
                assertThrows(IllegalStateException::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) }
                }
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `非法十六进制与非有限浮点返回坏质量空值且不丢正常点`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            // DT900 的两字为 0x7FC00000（NaN，低字在前）。
            server.words.getValue("D")[900] = 0x0000
            server.words.getValue("D")[901] = 0x7fc0
            server.rawOverride[0] = "ZZZZ"
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("broken", "DT0:UINT16"),
                    DeviceAddress("nan", "DT900:FLOAT32"),
                    DeviceAddress("good", "DT10:INT16"),
                ))
                assertEquals(listOf("INVALID_DATA", "INVALID_DATA", "OK"), readings.map { it.quality })
                assertNull(readings[0].value)
                assertNull(readings[1].value)
                assertTrue(!readings[0].error.isNullOrBlank() && !readings[1].error.isNullOrBlank())
                assertEquals(-25, readings[2].value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `并发读取按请求串行且互不串帧`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readers = (1..8).map { async { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))).single().value } }
                assertEquals(List(8) { 1234 }, readers.map { it.await() })
                assertEquals(8, server.requests.size)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `本地超时是普通异常而外部取消保持取消语义`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val connection = DeviceConnection("mewtocol:tcp://127.0.0.1:${silent.localPort}?station=1", "mewtocol", 500)
            val session = client.connect(connection)
            try {
                val error = assertThrows(Exception::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) }
                }
                assertFalse(error is CancellationException)
                assertThrows(IllegalStateException::class.java) {
                    runBlocking { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) }
                }
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `关闭会话立即解除阻塞读取`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val session = client.connect(DeviceConnection("mewtocol:tcp://127.0.0.1:${silent.localPort}?station=1", "mewtocol", 5000))
            val waiting = async { runCatching { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) } }
            delay(150)
            session.close()
            assertTrue(withTimeout(2000) { waiting.await() }.isFailure)
        }
    }

    @Test
    fun `轮询观察返回初值与变化`() = runBlocking<Unit> {
        MewtocolFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(5000) { session.observe(listOf(DeviceAddress("counter", "DT0:UINT16")), 100).take(2).toList() } }
                delay(300)
                server.words.getValue("D")[0] = 4321
                val values = observed.await()
                assertEquals(listOf(1234, 4321), values.map { it.value })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `断线后新会话在原端口读取恢复后的新值`() = runBlocking<Unit> {
        val server = MewtocolFixture()
        val port = server.port
        val session = client.connect(server.connection())
        try {
            assertEquals(1234, session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))).single().value)
            server.close()
            assertThrows(IOException::class.java) {
                runBlocking { session.read(listOf(DeviceAddress("counter", "DT0:UINT16"))) }
            }
            MewtocolFixture(port).use { restored ->
                restored.words.getValue("D")[0] = 777
                val recovered = client.connect(restored.connection())
                try {
                    assertEquals(777, recovered.read(listOf(DeviceAddress("counter", "DT0:UINT16"))).single().value)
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
        assertEquals("mewtocol", protocol.driverId)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(DeviceAddress("temperature", "DT100:FLOAT32")))
        listOf("mewtocol:tcp://127.0.0.1:2049", "mewtocol:tcp://127.0.0.1:2049?station=0",
            "mewtocol:tcp://127.0.0.1:2049?station=100", "mewtocol:tcp://127.0.0.1:2049?station=EE",
            "mewtocol:tcp://127.0.0.1:2049?station=1&extra=1", "mewtocol:tcp://127.0.0.1:0?station=1",
            "mewtocol:tcp://127.0.0.1:2049/path?station=1").forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        val connection = DeviceConnection("mewtocol:tcp://127.0.0.1:2049?station=1")
        listOf("WR0:UINT16", "DT65535:FLOAT32", "R0:UINT16", "DT0:BOOL", "R10000:BOOL", "DT-1:UINT16", "X0:FLOAT64").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(connection, listOf(DeviceAddress("bad", address)))
            }
        }
    }
}

/** 独立最小主站服务：按固定帧规则应答，不引用生产编解码。 */
private class MewtocolFixture(requestedPort: Int = 0) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) }
    private val accepted = ConcurrentLinkedQueue<Socket>()
    val port: Int get() = server.localPort
    val requests = ConcurrentLinkedQueue<String>()
    val words = mutableMapOf(
        "D" to mutableMapOf(0 to 1234, 10 to 0xffe7, 20 to 0x0000, 21 to 0x422a),
        "L" to mutableMapOf(5 to 7),
    )
    val rawOverride = mutableMapOf<Int, String>()
    @Volatile var errorCode: String? = null

    init {
        executor.execute {
            try {
                server.accept().use { socket ->
                    accepted.add(socket)
                    serve(socket)
                }
            } catch (error: Throwable) {
                if (!closed.get() && !(error is IOException && closed.get())) failures.add(error)
            }
        }
    }

    fun connection() = DeviceConnection("mewtocol:tcp://127.0.0.1:$port?station=1", "mewtocol", 2000)

    private fun serve(socket: Socket) {
        val input = socket.getInputStream().bufferedReader(Charsets.US_ASCII)
        val output = socket.getOutputStream()
        while (!closed.get()) {
            val line = input.readLine() ?: return
            val frame = line + "\r"
            requests.add(frame)
            output.write(reply(frame).toByteArray(Charsets.US_ASCII))
            output.flush()
        }
    }

    private fun reply(frame: String): String {
        val text = frame.trimEnd('\r')
        val station = text.substring(1, 3)
        val error = errorCode
        if (error != null) {
            return response("%$station!$error")
        }
        val body = text.substring(4, text.length - 2)
        return when (body.substring(0, 2)) {
            "RD" -> {
                val area = body[2].toString()
                val start = body.substring(3, 8).toInt()
                val end = body.substring(8, 13).toInt()
                response("%$station\$RD" + (start..end).joinToString("") { word(it, area) })
            }
            "RC" -> {
                val area = body[3]
                val contact = body.substring(4, 8).toInt()
                response("%$station\$RC" + if (area == 'R' && contact == 0) "1" else "0")
            }
            else -> response("%$station!40")
        }
    }

    private fun word(index: Int, area: String): String {
        rawOverride[index]?.let { return it }
        val value = words[area]?.get(index) ?: 0
        return "%04x".format(value).let { it.substring(2, 4) + it.substring(0, 2) }.uppercase()
    }

    /** 独立 BCC：异或包含首个 '%' 的整段载荷。 */
    private fun response(payload: String): String {
        var accumulator = 0
        payload.forEach { accumulator = accumulator xor it.code }
        return payload + accumulator.toString(16).uppercase().padStart(2, '0') + "\r"
    }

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
