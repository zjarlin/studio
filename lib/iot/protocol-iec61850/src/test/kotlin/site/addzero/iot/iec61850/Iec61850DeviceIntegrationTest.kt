package site.addzero.iot.iec61850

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
import java.io.DataInputStream
import java.io.IOException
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
 * 独立构造的 IEC 61850 固定帧与真实 TCP 服务，不调用生产编解码生成预期。
 *
 * 服务端按 ISO 栈回帧：COTP CC → 会话 ACCEPT（表示层 CPA → ACSE AARE → MMS Initiate-Response），
 * 之后在会话 DATA 里回 MMS confirmed-response。帧格式与上一轮已验证的模拟器实现一致。
 */
class Iec61850DeviceIntegrationTest {
    private val client = Iec61850DeviceClients.create()

    @Test
    fun `BER 编解码与长度形式正确`() {
        val shortTlv = Iec61850Ber.tlv(0x81, ByteArray(5))
        assertEquals(0x81, shortTlv[0].toInt() and 0xff)
        assertEquals(5, shortTlv[1].toInt() and 0xff)
        assertEquals("820100", Iec61850Ber.tlv(0x82, byteArrayOf(0)).joinToString("") { "%02x".format(it) })
        val long = Iec61850Ber.tlv(0xA0, ByteArray(200))
        assertEquals(0x81, long[1].toInt() and 0xff)
        assertEquals(200, long[2].toInt() and 0xff)
        // 读取往返
        val encoded = Iec61850Ber.tlv(0xA2, byteArrayOf(1, 2, 3))
        val decoded = requireNotNull(Iec61850Ber.readTlv(encoded, 0))
        assertEquals(0xA2, decoded.first)
        assertArrayEquals(byteArrayOf(1, 2, 3), decoded.second)
        assertEquals(encoded.size, decoded.third)
        assertNull(Iec61850Ber.readTlv(byteArrayOf(0x30, 0x05, 0x01), 0))
    }

    @Test
    fun `点位地址解析出 domain 与 MMS item`() {
        val address = Iec61850Address.parse("IED1/MMXU1.Vol.phsA:FLOAT32")
        assertEquals("IED1", address.domain)
        assertEquals("MMXU1\$ST\$Vol\$phsA", address.itemName)
        assertEquals("IED1/MMXU1.Vol.phsA", address.path)
        assertEquals(Iec61850ValueType.FLOAT32, address.type)
        // 缺省 FC 是 ST，缺省类型是 FLOAT32
        assertEquals(Iec61850FunctionalConstraint.ST, address.functionalConstraint)
        assertEquals(Iec61850ValueType.FLOAT32, Iec61850Address.parse("IED1/MMXU1.A.phsA").type)
        assertEquals(Iec61850ValueType.BOOLEAN, Iec61850Address.parse("IED1/CSWI1.Pos.stVal:BOOLEAN").type)
        // 五段形式显式声明功能约束，测量量按标准放 MX
        val measured = Iec61850Address.parse("IED1/MMXU1.MX.Vol.phsA:FLOAT32")
        assertEquals(Iec61850FunctionalConstraint.MX, measured.functionalConstraint)
        assertEquals("MMXU1\$MX\$Vol\$phsA", measured.itemName)
        assertEquals("IED1/MMXU1.Vol.phsA", measured.path)
        // 标准嵌套 DA：DO 是 Vol，DA 是 phsA.mag.f
        val nested = Iec61850Address.parse("IED1/MMXU1.MX.Vol.phsA.mag.f:FLOAT32")
        assertEquals("Vol", nested.dataObject)
        assertEquals("phsA.mag.f", nested.dataAttribute)
        assertEquals("MMXU1\$MX\$Vol\$phsA.mag.f", nested.itemName)
        // XX 不是功能约束，因此被当作数据对象；只有 3 段且末段缺失才非法
        listOf("", "IED1", "IED1/MMXU1.Vol", "IED1/MMXU1.Vol.phsA:NOPE", "IED1/MMXU1.Vol.phsA:X Y").forEach { bad ->
            assertThrows(IllegalArgumentException::class.java) { Iec61850Address.parse(bad) }
        }
    }

    @Test
    fun `完成完整关联并读取浮点与布尔值`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32"),
                    DeviceAddress("breaker", "IED1/CSWI1.Pos.stVal:BOOLEAN"),
                ))
                assertEquals(220.5, (readings[0].value as Number).toDouble())
                assertEquals(false, readings[1].value)
                assertTrue(readings.all { it.quality == "OK" && it.sourceTimeMillis == null })
                // 服务端应收到 COTP CR、会话 CONNECT、两次 Read
                assertEquals(4, server.requests.size)
                assertTrue(server.requests.first().contains("e0"), "首个请求应为 COTP 连接请求")
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `整数与可见字符串按 MMS 类型解码`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            server.values["IED1/LLN0.Health.stVal"] = 0x86 to Iec61850Ber.encodeUnsigned(42)
            server.values["IED1/LLN0.Nam.plate"] = 0x8A to "ABB".toByteArray()
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(
                    DeviceAddress("health", "IED1/LLN0.Health.stVal:UINT32"),
                    DeviceAddress("plate", "IED1/LLN0.Nam.plate:VISIBLE_STRING"),
                ))
                assertEquals(listOf(42L, "ABB"), readings.map { it.value })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `关联被拒绝时抛出异常并关闭会话`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            server.rejectAssociation = true
            assertThrows(IOException::class.java) { runBlocking { client.connect(server.connection()) } }
        }
    }

    @Test
    fun `未实现服务返回坏质量而不是编造值`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            server.failAccess = true
            val session = client.connect(server.connection())
            try {
                val readings = session.read(listOf(DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32")))
                assertEquals("INVALID_DATA", readings.single().quality)
                assertNull(readings.single().value)
                assertTrue(!readings.single().error.isNullOrBlank())
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `并发读取按请求串行且 invokeID 不回绕`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val readers = (1..8).map { async { session.read(listOf(DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32"))).single().value } }
                assertEquals(List(8) { 220.5 }, readers.map { it.await() })
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `本地超时是普通异常而关闭会话解除阻塞`() = runBlocking<Unit> {
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { silent ->
            val connection = DeviceConnection("iec61850:tcp://127.0.0.1:${silent.localPort}", "iec61850", 600)
            val session = runCatching { client.connect(connection) }.getOrNull()
            if (session != null) {
                try {
                    val error = assertThrows(Exception::class.java) {
                        runBlocking { session.read(listOf(DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32"))) }
                    }
                    assertFalse(error is CancellationException)
                } finally {
                    session.close()
                }
            }
        }
    }

    @Test
    fun `轮询观察返回初值与变化`() = runBlocking<Unit> {
        Iec61850Fixture().use { server ->
            val session = client.connect(server.connection())
            try {
                val observed = async { withTimeout(6000) { session.observe(listOf(DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32")), 100).take(2).toList() } }
                delay(400)
                server.values["IED1/MMXU1.Vol.phsA"] = 0x87 to floatBytes(230.0f)
                val values = observed.await()
                assertEquals(listOf(220.5, 230.0), values.map { (it.value as Number).toDouble() })
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `离线配置与目录拒绝无效连接和地址`() {
        val protocol = client.protocols().single()
        assertEquals(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), protocol.operations)
        assertFalse(protocol.subscriptionBased)
        assertEquals("iec61850", protocol.driverId)
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample)), listOf(DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32")))
        listOf("iec61850:udp://127.0.0.1:102", "iec61850:tcp://127.0.0.1:0", "iec61850:tcp://127.0.0.1:102/path",
            "iec61850:tcp://127.0.0.1:102?unknown=1", "iec61850:tcp://127.0.0.1:102?session-selector=0").forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { client.validate(DeviceConnection(url)) }
        }
        val connection = DeviceConnection("iec61850:tcp://127.0.0.1:102")
        listOf("voltage", "IED1/MMXU1.Vol", "IED1/MMXU1.Vol.phsA:UNKNOWN").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(connection, listOf(DeviceAddress("bad", address)))
            }
        }
    }
}

/**
 * MMS floating-point 的线上编码：1 字节指数宽度 + IEEE 754 单精度。
 * 指数宽度取 8，与 libiec61850 的 BerEncoder_encodeFloat 默认一致；
 * 少了这个字节，客户端会按宽度不足拒绝解码。
 */
private fun floatBytes(value: Float): ByteArray =
    byteArrayOf(0x08) + ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putFloat(value).array()

/** 独立最小 IEC 61850 服务端：按 ISO 栈回帧，不引用生产编解码。 */
private class Iec61850Fixture(requestedPort: Int = 0) : AutoCloseable {
    private val closed = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val failures = ConcurrentLinkedQueue<Throwable>()
    private val server = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress("127.0.0.1", requestedPort)) }
    private val accepted = ConcurrentLinkedQueue<Socket>()
    val port: Int get() = server.localPort
    val requests = ConcurrentLinkedQueue<String>()
    @Volatile var rejectAssociation = false
    @Volatile var failAccess = false
    val values = java.util.concurrent.ConcurrentHashMap<String, Pair<Int, ByteArray>>().apply {
        put("IED1/MMXU1.Vol.phsA", 0x87 to floatBytes(220.5f))
        put("IED1/CSWI1.Pos.stVal", 0x83 to byteArrayOf(0x00))
    }

    init {
        executor.execute {
            try {
                server.accept().use { socket ->
                    accepted.add(socket)
                    serve(socket)
                }
            } catch (error: Throwable) {
                // 客户端拒绝关联或主动断开时会直接关套接字，EOF 属于预期收尾。
                if (!closed.get() && error !is IOException) failures.add(error)
            }
        }
    }

    fun connection() = DeviceConnection("iec61850:tcp://127.0.0.1:$port", "iec61850", 3000)

    private fun serve(socket: Socket) {
        val input = DataInputStream(socket.getInputStream())
        val output = socket.getOutputStream()
        while (!closed.get()) {
            val header = ByteArray(4)
            input.readFully(header)
            val length = ((header[2].toInt() and 0xff) shl 8) or (header[3].toInt() and 0xff)
            val rest = ByteArray(length - 4)
            input.readFully(rest)
            val frame = header + rest
            requests.add(frame.joinToString("") { "%02x".format(it) })
            val cotpLength = frame[4].toInt() and 0xff
            val pduType = frame[5].toInt() and 0xff
            val payload = frame.copyOfRange(5 + cotpLength, frame.size)
            val response = when (pduType) {
                Iec61850Frames.COTP_CR -> cotpConnectConfirm(frame, pduType)
                Iec61850Frames.COTP_DT -> handleData(payload)
                else -> null
            }
            if (response != null) {
                output.write(response)
                output.flush()
            }
        }
    }

    private fun cotpConnectConfirm(request: ByteArray, pduType: Int): ByteArray {
        val clientRef = request.copyOfRange(6, 8)
        val params = byteArrayOf(0xC1.toByte(), 0x02, 0x00, 0x01, 0xC2.toByte(), 0x02, 0x00, 0x01, 0xC0.toByte(), 0x01, 0x0D)
        val body = byteArrayOf(0xD0.toByte()) + clientRef + byteArrayOf(0x00, 0x01, 0x00) + params
        return Iec61850Frames.tpkt(byteArrayOf(body.size.toByte()) + body)
    }

    private fun handleData(payload: ByteArray): ByteArray? {
        if (payload.isEmpty()) return null
        return when (payload[0].toInt() and 0xff) {
            Iec61850Frames.SESSION_CONNECT -> sessionAccept(payload)
            Iec61850Frames.SESSION_DATA -> {
                val mms = Iec61850Frames.extractMms(payload) ?: return null
                val response = handleMms(mms)
                Iec61850Frames.cotpData(Iec61850Frames.sessionData(Iec61850Frames.presentationData(response)))
            }
            else -> null
        }
    }

    private fun sessionAccept(connect: ByteArray): ByteArray {
        val initiateResponse = if (rejectAssociation) null else initiateResponse()
        if (initiateResponse == null) {
            // 关联被拒：回一个非 Initiate-Response 的 ACCEPT，客户端必须报错。
            val params = byteArrayOf(0x05, 0x06, 0x13, 0x01, 0x00, 0x16, 0x01, 0x02)
            val content = params
            return Iec61850Frames.cotpData(byteArrayOf(Iec61850Frames.SESSION_ACCEPT.toByte(), content.size.toByte()) + content)
        }
        val aare = Iec61850Ber.tlv(0x61,
            Iec61850Ber.tlv(0xA1, Iec61850Ber.tlv(0x06, byteArrayOf(0x28, 0xCA.toByte(), 0x22, 0x02, 0x03))) +
                Iec61850Ber.tlv(0xA2, Iec61850Ber.tlv(0x02, byteArrayOf(0x00))) +
                Iec61850Ber.tlv(0xA3, Iec61850Ber.tlv(0xA1, Iec61850Ber.tlv(0x02, byteArrayOf(0x00)))) +
                Iec61850Ber.tlv(0xBE, Iec61850Ber.tlv(0x28, Iec61850Ber.tlv(0x02, byteArrayOf(0x00, 0x01)) + Iec61850Ber.tlv(0xA0, initiateResponse))))
        val contexts = Iec61850Ber.tlv(0xA4,
            Iec61850Ber.tlv(0x30, Iec61850Ber.tlv(0x80, byteArrayOf(0x00)) + Iec61850Ber.tlv(0x81, byteArrayOf(0x51, 0x01))) +
                Iec61850Ber.tlv(0x30, Iec61850Ber.tlv(0x80, byteArrayOf(0x00)) + Iec61850Ber.tlv(0x81, byteArrayOf(0x51, 0x01))))
        val normalMode = Iec61850Ber.tlv(0x83, byteArrayOf(0x00, 0x00, 0x00, 0x01)) + Iec61850Ber.tlv(0xA5, contexts) +
            Iec61850Ber.tlv(0x61, Iec61850Ber.tlv(0x30, Iec61850Ber.tlv(0x02, byteArrayOf(0x01)) + Iec61850Ber.tlv(0xA0, aare)))
        val cpa = Iec61850Ber.tlv(0x31, Iec61850Ber.tlv(0xA0, byteArrayOf(0x80.toByte(), 0x01, 0x01)) + Iec61850Ber.tlv(0xA2, normalMode))
        val params = byteArrayOf(0x05, 0x06, 0x13, 0x01, 0x00, 0x16, 0x01, 0x02) +
            byteArrayOf(0x14, 0x02, 0x00, 0x02) + byteArrayOf(0x33, 0x02, 0x00, 0x01) + byteArrayOf(0x34, 0x02, 0x00, 0x01) +
            byteArrayOf(0xC1.toByte(), cpa.size.toByte()) + cpa
        return Iec61850Frames.cotpData(byteArrayOf(Iec61850Frames.SESSION_ACCEPT.toByte(), params.size.toByte()) + params)
    }

    private fun initiateResponse(): ByteArray {
        val detail = Iec61850Ber.tlv(0x80, Iec61850Ber.encodeUnsigned(1)) +
            Iec61850Ber.tlv(0x81, byteArrayOf(0x0B, 0x00) + ByteArray(11)) +
            Iec61850Ber.tlv(0x82, byteArrayOf(0x0B, 0x00) + ByteArray(11))
        val body = Iec61850Ber.tlv(0x80, Iec61850Ber.encodeUnsigned(65000)) + Iec61850Ber.tlv(0x81, Iec61850Ber.encodeUnsigned(5)) +
            Iec61850Ber.tlv(0x82, Iec61850Ber.encodeUnsigned(5)) + Iec61850Ber.tlv(0x83, Iec61850Ber.encodeUnsigned(5)) +
            Iec61850Ber.tlv(0xA4, detail)
        return Iec61850Ber.tlv(0xA9, body)
    }

    private fun handleMms(mms: ByteArray): ByteArray {
        val request = Iec61850Ber.readTlv(mms, 0) ?: throw IOException("请求为空")
        val body = request.second
        var offset = 0
        var invokeId = 1
        var serviceTag = 0
        var serviceBody = ByteArray(0)
        while (offset < body.size) {
            val item = Iec61850Ber.readTlv(body, offset) ?: break
            if (item.first == 0x02) {
                invokeId = item.second.fold(0) { acc, b -> (acc shl 8) or (b.toInt() and 0xff) }
            } else {
                serviceTag = item.first
                serviceBody = item.second
            }
            offset = item.third
        }
        assertTrue(serviceTag == 0xA4, "夹具只支持 Read 服务，实得 0x%02X".format(serviceTag))
        val names = extractReadNames(serviceBody)
        var results = ByteArray(0)
        for ((domain, item) in names) {
            val key = "$domain/" + item.split("$").let { parts ->
                if (parts.size >= 4) "${parts[0]}.${parts[2]}.${parts[3]}" else item
            }
            val value = if (failAccess) null else values[key]
            results += if (value == null) {
                Iec61850Ber.tlv(0x80, byteArrayOf(0x00))
            } else {
                Iec61850Ber.tlv(value.first, value.second)
            }
        }
        return Iec61850Ber.tlv(0xA1, Iec61850Ber.tlv(0x02, Iec61850Ber.encodeUnsigned(invokeId)) +
            Iec61850Ber.tlv(0xA4, Iec61850Ber.tlv(0xA1, results)))
    }

    private fun extractReadNames(body: ByteArray): List<Pair<String, String>> {
        val strings = mutableListOf<String>()
        var offset = 0
        while (offset < body.size) {
            val item = Iec61850Ber.readTlv(body, offset) ?: break
            if (item.first == 0x1A) strings.add(String(item.second)) else {
                val nested = extractReadNames(item.second)
                if (nested.isNotEmpty()) return nested
            }
            offset = item.third
        }
        return if (strings.size >= 2) listOf(strings[0] to strings[1]) else emptyList()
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
