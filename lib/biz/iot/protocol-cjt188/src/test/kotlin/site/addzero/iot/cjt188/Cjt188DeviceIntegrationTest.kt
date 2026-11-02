package site.addzero.iot.cjt188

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

/** 固定帧由独立 python_cjt188 生成；测试不调用生产编码器创建预期。 */
class Cjt188DeviceIntegrationTest {
    private val client = Cjt188DeviceClients.create()
    private val volume = DeviceAddress("volume", "901F/total-volume")

    @Test
    fun `一次请求读取完整数据块并保留工程值及表内时间`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val values = session.read(vectors.map { DeviceAddress(it.di, it.di) })
                assertEquals(vectors.map { it.value }, values.map { it.value })
                assertTrue(values.all { it.quality == "OK" && it.sourceTimeMillis == null })
                assertEquals(listOf("fefefe" + vectors.first().request), server.requests.toList())
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `单位归一化且无效日期不会伪装为正常来源时间`() = runBlocking<Unit> {
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                server.fault = "litres"
                assertEquals(1.23456, (session.read(listOf(volume)).single().value as Number).toDouble(), 1e-9)
                server.fault = "unit"
                val invalidUnit = session.read(listOf(volume)).single()
                assertNull(invalidUnit.value)
                assertEquals("INVALID_DATA", invalidUnit.quality)
                server.fault = "date"
                val fields = session.read(vectors.map { DeviceAddress(it.di, it.di) })
                val stamp = fields.single { it.key == "901F/meter-time" }
                assertNull(stamp.value)
                assertEquals("INVALID_DATA", stamp.quality)
                assertEquals(1234.56, fields.first().value)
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
                for ((fault, quality) in listOf("error" to "CJT188_ERROR", "bcd" to "INVALID_DATA", "size" to "INVALID_DATA")) {
                    server.fault = fault
                    val result = session.read(listOf(volume)).single()
                    assertNull(result.value)
                    assertEquals(quality, result.quality)
                    assertFalse(result.error.isNullOrBlank())
                }
                server.fault = ""
                assertEquals(1234.56, session.read(listOf(volume)).single().value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `错误校验表地址数据标识控制码与半帧终止连接`() = runBlocking<Unit> {
        for (fault in listOf("checksum", "address", "type", "di", "sequence", "control", "start", "end", "truncated")) {
            MeterFixture().use { server ->
                server.fault = fault
                val session = client.connect(server.connection())
                try {
                    assertThrows(IOException::class.java) { runBlocking { session.read(listOf(volume)) } }
                    assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(volume)) } }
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
                assertThrows(Exception::class.java) { runBlocking { session.read(listOf(volume)) } }
                assertEquals(1, server.requests.size)
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(volume)) } }
            } finally {
                session.close()
            }
        }
        MeterFixture().use { server ->
            server.fault = "silent"
            val session = client.connect(server.connection())
            try {
                assertThrows(TimeoutCancellationException::class.java) {
                    runBlocking { withTimeout(100) { session.read(listOf(volume)) } }
                }
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(listOf(volume)) } }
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
        val reading = async { runCatching { session.read(listOf(volume)) } }
        withTimeout(1000) { while (server.requests.isEmpty()) { delay(10) } }
        session.close()
        assertTrue(withTimeout(500) { reading.await() }.isFailure)
        server.close()
        MeterFixture(port).use { recovered ->
            val next = client.connect(recovered.connection())
            try {
                assertEquals(1234.56, next.read(listOf(volume)).single().value)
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
                val observed = async { withTimeout(3000) { session.observe(listOf(volume), 100).take(3).toList() } }
                withTimeout(1000) { while (server.requests.size < 2) { delay(10) } }
                server.fault = "changed"
                delay(200)
                server.fault = "error"
                val values = observed.await()
                assertEquals(listOf(1234.56, 1234.57, null), values.map { it.value })
                assertEquals(listOf("OK", "OK", "CJT188_ERROR"), values.map { it.quality })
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
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(volume))
        for (options in listOf("", "meter-address=1", "meter-address=99999999999999", "meter-address=AAAAAAAAAAAA",
            "meter-address=00000000000001&meter-address=00000000000002", "meter-address=00000000000001&unknown=1")) {
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(DeviceConnection("cjt188:tcp://127.0.0.1:1?$options&meter-type=16"))
            }
        }
        val config = DeviceConnection(requireNotNull(protocol.connectionExample))
        for (address in listOf("02800003", "0201ff00", "901F/total-volume:FLOAT32", "not-a-di")) {
            assertThrows(IllegalArgumentException::class.java) { client.validate(config, listOf(DeviceAddress("value", address))) }
        }
        MeterFixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val first = async { session.read(listOf(volume)) }
                val second = async { session.read(listOf(volume)) }
                assertEquals(1234.56, first.await().single().value)
                assertEquals(1234.56, second.await().single().value)
            } finally {
                session.close()
            }
        }
    }
}

internal data class MeterVector(val di: String, val value: Any, val request: String, val response: String)
private const val REQUEST = "68100100000000000001031f90002c16"
private const val RESPONSE = "68100100000000000081161f9000563412002c674500002c000001121026200000c816"
internal val vectors = listOf(
    MeterVector("901F/total-volume", 1234.56, REQUEST, RESPONSE),
    MeterVector("901F/settlement-volume", 45.67, REQUEST, RESPONSE),
    MeterVector("901F/meter-time", "2026-10-12T01:00:00", REQUEST, RESPONSE),
    MeterVector("901F/status", 0, REQUEST, RESPONSE),
)

private class MeterFixture(requestedPort: Int = 0) : AutoCloseable {
    private val executor = Executors.newSingleThreadExecutor()
    private val closed = AtomicBoolean(false)
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket()
    private var client: Socket? = null
    val port: Int
    val requests = ConcurrentLinkedQueue<String>()
    @Volatile var fault = ""

    init {
        server.reuseAddress = true
        server.bind(InetSocketAddress("127.0.0.1", requestedPort))
        port = server.localPort
        executor.execute {
            try {
                serve()
            } catch (error: Throwable) {
                if (!closed.get() && error !is IOException) { failures.add(error) }
            }
        }
    }

    fun connection() = DeviceConnection("cjt188:tcp://127.0.0.1:$port?meter-address=00000000000001&meter-type=16", "cjt188", 700)

    private fun serve() {
        val socket = server.accept()
        client = socket
        socket.use {
            val input = DataInputStream(socket.getInputStream())
            while (!closed.get()) {
                val request = input.readNBytes(19)
                if (request.isEmpty()) { return }
                requests.add(request.hex())
                assertEquals("fefefe68100100000000000001031f90", request.copyOf(16).hex())
                assertEquals(request.sliceArray(3..16).sumOf { it.toInt() and 0xff } and 0xff, request[17].toInt() and 0xff)
                if (fault == "silent") { continue }
                var response = RESPONSE.bytes()
                response[13] = request[16]
                when (fault) {
                    "error" -> response = "681001000000000000c101010016".bytes()
                    "address" -> response[2] = 2
                    "type" -> response[1] = 0x30
                    "di" -> response[11] = 0x20
                    "sequence" -> response[13]++
                    "control" -> response[9] = 0xa1.toByte()
                    "start" -> response[0] = 0x67
                    "end" -> response[response.lastIndex] = 0x17
                    "bcd" -> response[14] = 0xfa.toByte()
                    "changed" -> response[14] = 0x57
                    "unit" -> response[18] = 0x11
                    "litres" -> response[18] = 0x29
                    "date" -> response[28] = 0x13
                    "size" -> {
                        response = response.copyOf(response.size - 1)
                        response[10] = 21
                        response[response.lastIndex] = 0x16
                    }
                }
                response[response.lastIndex - 1] = response.dropLast(2).sumOf { it.toInt() and 0xff }.toByte()
                if (fault == "checksum") { response[response.lastIndex - 1]++ }
                if (fault == "truncated") {
                    socket.getOutputStream().write(response.copyOf(15))
                    return
                }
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
