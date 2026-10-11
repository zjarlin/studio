package site.addzero.iot.dlt645

import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import java.io.DataInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** 固定帧由独立 python-dlt645 0.1.4 生成；测试不调用生产编码器创建预期。 */
class Dlt645DeviceIntegrationTest {
    private val client = Dlt645DeviceClients.create()
    private val voltage = DeviceAddress("voltage", "02010100")

    @Test
    fun `标准请求读取固定 BCD 向量并保留工程单位与负号`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val values = session.read(vectors.map { DeviceAddress(it.di, it.di) })
                assertEquals(vectors.map { it.value }, values.map { it.value })
                assertTrue(values.all { it.quality == "OK" && it.sourceTimeMillis == null })
                assertEquals(vectors.map { "fefefefe" + it.request }, server.requests.toList())
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `拒绝数据与无效 BCD 返回空值且不污染后续读取`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                for ((fault, quality) in listOf("error" to "DLT645_ERROR", "bcd" to "INVALID_DATA", "size" to "INVALID_DATA")) {
                    server.fault = fault
                    val result = session.read(listOf(voltage)).single()
                    assertNull(result.value)
                    assertEquals(quality, result.quality)
                    assertFalse(result.error.isNullOrBlank())
                }
                server.fault = ""
                assertEquals(220.5, session.read(listOf(voltage)).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `错误校验表地址数据标识控制码与半帧终止连接`() = runBlocking<Unit> {
        for (fault in listOf("checksum", "address", "di", "control", "start", "end", "truncated")) {
            MeterFixture().use { server ->
                server.fault = fault
                val session = client.connect(server.connection())
                try {
                    assertThrows(IOException::class.java) { runBlocking { session.read(listOf(voltage)) } }
                    assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(voltage)) } }
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `超时只发送一次且外部取消保持取消语义`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            server.fault = "silent"
            val session = client.connect(server.connection())
            try {
                assertThrows(Exception::class.java) { runBlocking { session.read(listOf(voltage)) } }
                assertEquals(1, server.requests.size)
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(voltage)) } }
            } finally {
                session.close()
            }
        }
        MeterFixture().use { server ->
            server.fault = "silent"
            val session = client.connect(server.connection())
            try {
                assertThrows(TimeoutCancellationException::class.java) {
                    runBlocking { withTimeout(100) { session.read(listOf(voltage)) } }
                }
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(voltage)) } }
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `显式关闭解除等待且断线后允许新会话在同端口恢复`() = runBlocking<Unit> {
        val server = MeterFixture()
        val port = server.port
        val session = client.connect(server.connection())
        server.fault = "silent"
        val reading = async { runCatching { session.read(listOf(voltage)) } }
        withTimeout(1000) { while (server.requests.isEmpty()) { delay(10) } }
        session.close()
        assertTrue(withTimeout(500) { reading.await() }.isFailure)
        server.close()
        MeterFixture(port).use { recovered ->
            val next = client.connect(recovered.connection())
            try {
                assertEquals(220.5, next.read(listOf(voltage)).single().value)
            } finally {
                next.close()
            }
        }
    }

    @Test
    fun `观察真实轮询并输出变化和坏质量`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(3000) { session.observe(listOf(voltage), 100).take(3).toList() } }
                withTimeout(1000) { while (server.requests.size < 2) { delay(10) } }
                server.fault = "changed"
                delay(200)
                server.fault = "error"
                val values = observed.await()
                assertEquals(listOf(220.5, 221.5, null), values.map { it.value })
                assertEquals(listOf("OK", "OK", "DLT645_ERROR"), values.map { it.quality })
                assertTrue(values.first().initial)
                assertTrue(server.requests.size >= 3)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `共享会话串行读取且校验不连接网络`() = runBlocking<Unit> {
        val protocol = client.protocols().single()
        assertEquals(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), protocol.operations)
        assertFalse(protocol.subscriptionBased)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(voltage))
        for (options in listOf("", "meter-address=1", "meter-address=999999999999", "meter-address=AAAAAAAAAAAA",
            "meter-address=000000000001&meter-address=000000000002", "meter-address=000000000001&unknown=1")) {
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(DeviceConnection("dlt645:tcp://127.0.0.1:1?$options"))
            }
        }
        val config = DeviceConnection(requireNotNull(protocol.connectionExample))
        for (address in listOf("02800003", "0201ff00", "02010100:FLOAT32", "not-a-di")) {
            assertThrows(IllegalArgumentException::class.java) { client.validate(config, listOf(DeviceAddress("value", address))) }
        }
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val first = async { session.read(listOf(voltage)) }
                val second = async { session.read(listOf(voltage)) }
                assertEquals(220.5, first.await().single().value)
                assertEquals(220.5, second.await().single().value)
            } finally {
                session.close()
            }
        }
    }
}

internal data class MeterVector(val di: String, val value: Double, val request: String, val response: String)
internal val vectors = listOf(
    MeterVector("02010100", 220.5, "6801000000000068110433343435b616", "68010000000000689106333434353855c516"),
    MeterVector("00010000", 1234.56, "6801000000000068110433333433b316", "6801000000000068910833333433896745339f16"),
    MeterVector("02020100", 12.345, "6801000000000068110433343535b716", "68010000000000689107333435357856343c16"),
    MeterVector("02030000", 1.2345, "6801000000000068110433333635b716", "68010000000000689107333336357856343c16"),
    MeterVector("02040000", -0.1234, "6801000000000068110433333735b816", "68010000000000689107333337356745b39a16"),
    MeterVector("02060000", 0.95, "6801000000000068110433333935ba16", "6801000000000068910633333935833cfb16"),
    MeterVector("02800002", 50.01, "680100000000006811043533b3353616", "680100000000006891063533b33534836f16"),
)

private class MeterFixture(requestedPort: Int = 0) : AutoCloseable {
    private val executor = Executors.newSingleThreadExecutor()
    private val closed = AtomicBoolean(false)
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) }
    private var client: Socket? = null
    val port = server.localPort
    val requests = ConcurrentLinkedQueue<String>()
    @Volatile var fault = ""

    init {
        executor.execute {
            try {
                serve()
            } catch (error: Throwable) {
                if (!closed.get() && error !is IOException) {
                    failures.add(error)
                }
            }
        }
    }

    fun connection() = DeviceConnection("dlt645:tcp://127.0.0.1:$port?meter-address=000000000001", "dlt645", 700)

    private fun serve() {
        val socket = server.accept()
        client = socket
        socket.use {
            val input = DataInputStream(socket.getInputStream())
            while (!closed.get()) {
                val request = input.readNBytes(20)
                if (request.isEmpty()) { return }
                val hex = request.hex()
                requests.add(hex)
                val vector = vectors.single { "fefefefe" + it.request == hex }
                if (fault == "silent") { continue }
                var response = if (fault == "error") "6801000000000068d10135d816".bytes() else vector.response.bytes()
                when (fault) {
                    "address" -> response[1] = 2
                    "di" -> response[10] = 0x34
                    "control" -> response[8] = 0xb1.toByte()
                    "start" -> response[7] = 0x69
                    "end" -> response[response.lastIndex] = 0x17
                    "bcd" -> response[14] = 0x4d
                    "changed" -> response[14] = 0x48
                    "size" -> { response = response.copyOf(response.size - 1); response[9] = 5; response[response.lastIndex] = 0x16 }
                }
                response[response.lastIndex - 1] = response.dropLast(2).sumOf { it.toInt() and 0xff }.toByte()
                if (fault == "checksum") { response[response.lastIndex - 1]++ }
                if (fault == "truncated") {
                    socket.getOutputStream().write(response.copyOf(13))
                    return
                }
                socket.getOutputStream().write(byteArrayOf(-2, -2))
                response.asList().chunked(3).forEach { socket.getOutputStream().write(it.toByteArray()) }
            }
        }
    }

    override fun close() {
        if (closed.compareAndSet(false, true)) {
            server.close()
            client?.close()
            executor.shutdownNow()
            assertTrue(executor.awaitTermination(2, TimeUnit.SECONDS))
            failures.firstOrNull()?.let { throw AssertionError("测试服务失败", it) }
        }
    }
}

private fun String.bytes() = chunked(2).map { it.toInt(16).toByte() }.toByteArray()
private fun ByteArray.hex() = joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
