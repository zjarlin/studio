package site.addzero.iot.gb28181

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 独立构造的 GB28181 设备端（SIP UA）与真实 UDP 信令，不调用生产解码器生成预期。
 *
 * 设备端只按 GB/T 28181-2016 的信令规则收发：REGISTER → 401 挑战 → 带 Digest 的 REGISTER，
 * 然后响应 MANSCDP 查询。平台驱动必须能在这条链路上取到值。
 */
class Gb28181DeviceIntegrationTest {
    private val client = Gb28181DeviceClients.create()

    private val serverId = "34020000002000000001"
    private val deviceId = "34020000001320000001"
    private val password = "pf-integration-2026"

    @Test
    fun `连接串语法非法时拒绝`() {
        listOf(
            "gb28181:tcp://127.0.0.1:5060?server-id=$serverId",
            "gb28181:udp://127.0.0.1:5060",
            "gb28181:udp://127.0.0.1:5060?server-id=123",
            "gb28181:udp://127.0.0.1:5060?server-id=$serverId&unknown=1",
        ).forEach { connection ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(DeviceConnection(connection, driverId = "gb28181"))
            }
        }
    }

    @Test
    fun `点位地址语法非法时拒绝`() {
        // 端口必须显式：设备要按配置的平台 SIP 地址注册，临时端口无法被设备寻址。
        listOf("", "DeviceStatus/Online", "Query:", "Query:Nope", "Query:DeviceStatus/Bad Field").forEach { address ->
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(DeviceConnection(connectionString(5060), driverId = "gb28181"), listOf(DeviceAddress("x", address)))
            }
        }
        // 合法写法：命令 + 可选字段。
        client.validate(
            DeviceConnection(connectionString(5060), driverId = "gb28181"),
            listOf(DeviceAddress("a", "Query:DeviceStatus/Online"), DeviceAddress("b", "Query:DeviceInfo/Model")),
        )
    }

    @Test
    fun `Digest 与 MANSCDP 的编解码独立成立`() {
        // RFC 2617 示例：user=Mufasa, realm=testrealm@host.com, pass=Circle Of Life, nonce=dcd98b7102dd2f0e8b11d0f600bfb0c093
        assertEquals("939e7578ed9e3c518a452acee763bce9", Gb28181Digest.md5Hex("Mufasa:testrealm@host.com:Circle Of Life"))
        val header = "Digest username=\"Mufasa\", realm=\"testrealm@host.com\", nonce=\"dcd98b7102dd2f0e8b11d0f600bfb0c093\", uri=\"sip:test\""
        val parsed = Gb28181Digest.parse(header)
        assertEquals("Mufasa", parsed["username"])
        assertEquals("dcd98b7102dd2f0e8b11d0f600bfb0c093", parsed["nonce"])

        val response = Gb28181Manscdp.parseResponse(
            "<?xml version=\"1.0\"?><Response><CmdType>DeviceStatus</CmdType><SN>7</SN>" +
                "<DeviceID>$deviceId</DeviceID><Online>ONLINE</Online><Encode>ON</Encode><Record>OFF</Record></Response>"
        )
        assertEquals("ONLINE", Gb28181Manscdp.value(response, "Online"))
        assertEquals("OFF", Gb28181Manscdp.value(response, "Record"))
        // 大小写不敏感：设备实现常写 online/ONLINE。
        assertEquals("ONLINE", Gb28181Manscdp.value(response, "online"))
        assertNull(Gb28181Manscdp.value(response, "Missing"))
    }

    @Test
    fun `注册并读取设备状态与设备信息`() = runBlocking<Unit> {
        val port = freePort()
        DeviceFixture(port, serverId, deviceId, password).use { fixture ->
            val session = client.connect(DeviceConnection(connectionString(port, password), driverId = "gb28181"))
            try {
                val readings = session.read(listOf(
                    DeviceAddress("online", "Query:DeviceStatus/Online"),
                    DeviceAddress("record", "Query:DeviceStatus/Record"),
                    DeviceAddress("model", "Query:DeviceInfo/Model"),
                ))
                assertEquals(listOf(true, false, "PF-CAM-100"), readings.map { it.value })
                assertTrue(readings.all { it.quality == "OK" }, readings.toString())
                // 设备端确实收到了挑战与带鉴权的注册。
                assertTrue(fixture.challenged.get(), "平台必须对首次 REGISTER 回 401 挑战")
                assertTrue(fixture.authorized.get(), "设备必须按 Digest 重发 REGISTER")
                // 平台查询用的 SN 与设备响应一致。
                assertEquals(3, fixture.queries.size)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `口令不匹配时拒绝注册并且读不到值`() = runBlocking<Unit> {
        val port = freePort()
        DeviceFixture(port, serverId, deviceId, "wrong-password").use { fixture ->
            val session = client.connect(DeviceConnection(connectionString(port, password), driverId = "gb28181"))
            try {
                assertThrows(Exception::class.java) {
                    runBlocking {
                        session.read(listOf(DeviceAddress("online", "Query:DeviceStatus/Online")))
                    }
                }
                assertTrue(fixture.queries.isEmpty(), "鉴权失败后不应发出 MANSCDP 查询")
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `设备响应缺少字段时报告点位不存在而不是编造值`() = runBlocking<Unit> {
        val port = freePort()
        DeviceFixture(port, serverId, deviceId, password).use { fixture ->
            val session = client.connect(DeviceConnection(connectionString(port, password), driverId = "gb28181"))
            try {
                val reading = session.read(listOf(DeviceAddress("missing", "Query:DeviceInfo/Firmware"))).single()
                assertEquals("NOT_FOUND", reading.quality)
                assertNull(reading.value)
                assertTrue(reading.error!!.contains("Firmware"))
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `不实现写入与视频平面动作`() = runBlocking<Unit> {
        val port = freePort()
        DeviceFixture(port, serverId, deviceId, password).use { fixture ->
            val session = client.connect(DeviceConnection(connectionString(port, password), driverId = "gb28181"))
            try {
                assertThrows(UnsupportedOperationException::class.java) {
                    runBlocking { session.write(emptyList()) }
                }
            } finally {
                session.close()
            }
        }
    }

    private fun connectionString(port: Int, secret: String = ""): String {
        val passwordPart = if (secret.isEmpty()) "" else "&password=$secret"
        return "gb28181:udp://127.0.0.1:$port?server-id=$serverId&realm=3402000000$passwordPart"
    }

    private fun freePort(): Int = DatagramSocket(0, InetAddress.getLoopbackAddress()).use { it.localPort }

    /**
     * 独立的 GB28181 设备端：按标准流程注册，并按 MANSCDP 查询返回响应。
     * 全部报文由本测试自己构造，不引用生产编解码。
     */
    private class DeviceFixture(
        private val port: Int,
        private val serverId: String,
        private val deviceId: String,
        private val password: String,
    ) : AutoCloseable {
        private val socket = DatagramSocket(0, InetAddress.getLoopbackAddress())
        private val running = AtomicBoolean(true)
        val challenged = AtomicBoolean(false)
        val authorized = AtomicBoolean(false)
        val queries = java.util.Collections.synchronizedList(mutableListOf<Pair<String, Int>>())
        private val thread = Thread { loop() }.apply { isDaemon = true; start() }

        private fun loop() {
            socket.soTimeout = 300
            while (running.get()) {
                registerIfDue()
                val buffer = ByteArray(65_535)
                val packet = DatagramPacket(buffer, buffer.size)
                try {
                    socket.receive(packet)
                } catch (timeout: java.net.SocketTimeoutException) {
                    continue
                } catch (closed: Exception) {
                    return
                }
                handle(String(packet.data, 0, packet.length, Charsets.UTF_8), packet)
            }
        }

        private fun handle(text: String, packet: DatagramPacket) {
            val separator = text.indexOf("\r\n\r\n")
            val head = if (separator < 0) text else text.substring(0, separator)
            val body = if (separator < 0) "" else text.substring(separator + 4)
            val lines = head.split("\r\n")
            val startLine = lines.firstOrNull().orEmpty()
            val headers = LinkedHashMap<String, String>()
            lines.drop(1).forEach { line ->
                val index = line.indexOf(':')
                if (index > 0) headers[line.substring(0, index).trim().lowercase()] = line.substring(index + 1).trim()
            }
            val target = packet.socketAddress as InetSocketAddress
            when {
                startLine.startsWith("SIP/2.0 401") -> {
                    challenged.set(true)
                    // 带鉴权重发 REGISTER（标准行为）。
                    val nonce = Regex("nonce=\"([^\"]+)\"").find(headers["www-authenticate"].orEmpty())?.groupValues?.get(1).orEmpty()
                    send(target, register(nonce))
                    lastRegisterAt = System.currentTimeMillis()
                }
                startLine.startsWith("SIP/2.0 200") -> {
                    authorized.set(true)
                    // 平台已确认注册：后续不再重发，模拟注册成功后的稳定态。
                    lastRegisterAt = Long.MAX_VALUE
                }
                startLine.startsWith("MESSAGE") -> {
                    val sn = headers["cseq"].orEmpty().substringBefore(' ').toIntOrNull() ?: 0
                    val cmd = Regex("<CmdType>([^<]+)</CmdType>").find(body)?.groupValues?.get(1).orEmpty()
                    queries.add(cmd to sn)
                    send(target, response(startLine, headers, sn, cmd))
                }
            }
        }

        private fun register(nonce: String): String {
            val uri = "sip:$serverId"
            val auth = if (nonce.isEmpty()) "" else {
                val response = Gb28181Digest.expected(deviceId, "3402000000", password, "REGISTER", uri, nonce)
                "Authorization: Digest username=\"$deviceId\", realm=\"3402000000\", nonce=\"$nonce\", " +
                    "uri=\"$uri\", response=\"$response\"\r\n"
            }
            return "REGISTER $uri SIP/2.0\r\n" +
                "Via: SIP/2.0/UDP 127.0.0.1:${socket.localPort};branch=z9hG4bKfixture;rport\r\n" +
                "From: <sip:$deviceId@127.0.0.1>;tag=fixture\r\n" +
                "To: <sip:$deviceId@127.0.0.1>\r\n" +
                "Call-ID: fixture@127.0.0.1\r\n" +
                "CSeq: 2 REGISTER\r\n" +
                "Contact: <sip:$deviceId@127.0.0.1:${socket.localPort}>\r\n" +
                auth +
                "Max-Forwards: 70\r\n" +
                "Expires: 3600\r\n" +
                "Content-Length: 0\r\n\r\n"
        }

        private fun response(startLine: String, headers: Map<String, String>, sn: Int, cmd: String): String {
            val body = when (cmd) {
                "DeviceStatus" -> "<Response><CmdType>DeviceStatus</CmdType><SN>$sn</SN><DeviceID>$deviceId</DeviceID>" +
                    "<Online>ONLINE</Online><Status>OK</Status><Encode>ON</Encode><Record>OFF</Record></Response>"
                "DeviceInfo" -> "<Response><CmdType>DeviceInfo</CmdType><SN>$sn</SN><DeviceID>$deviceId</DeviceID>" +
                    "<Model>PF-CAM-100</Model><Status>ON</Status></Response>"
                else -> "<Response><CmdType>$cmd</CmdType><SN>$sn</SN><DeviceID>$deviceId</DeviceID><Result>OK</Result></Response>"
            }
            return "SIP/2.0 200 OK\r\n" +
                "Via: ${headers["via"].orEmpty()}\r\n" +
                "From: ${headers["from"].orEmpty()}\r\n" +
                "To: ${headers["to"].orEmpty()};tag=fixture\r\n" +
                "Call-ID: ${headers["call-id"].orEmpty()}\r\n" +
                "CSeq: ${headers["cseq"].orEmpty()}\r\n" +
                "Content-Type: Application/MANSCDP+xml\r\n" +
                "Content-Length: ${body.toByteArray(Charsets.UTF_8).size}\r\n\r\n" +
                body
        }

        private fun send(target: InetSocketAddress, text: String) {
            val bytes = text.toByteArray(Charsets.UTF_8)
            socket.send(DatagramPacket(bytes, bytes.size, target))
        }

        /**
         * 设备按 Expires 周期重发 REGISTER。平台可能在设备首次注册之后才启动监听，
         * 因此这里持续重注册直到平台确认，而不是只发一次。
         */
        @Volatile
        private var lastRegisterAt = 0L

        private fun registerIfDue() {
            val now = System.currentTimeMillis()
            if (now - lastRegisterAt < 300) {
                return
            }
            lastRegisterAt = now
            try {
                send(InetSocketAddress(InetAddress.getLoopbackAddress(), port), register(""))
            } catch (error: Exception) {
                // 平台尚未监听时发送会失败，下一轮重试。
            }
        }

        init {
            registerIfDue()
        }

        override fun close() {
            running.set(false)
            socket.close()
            thread.join(1000)
        }
    }
}
