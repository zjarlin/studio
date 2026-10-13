package site.addzero.iot.gb28181

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.concurrent.atomic.AtomicReference

/**
 * 与真实 ProtoForge 模拟器的端到端验收：平台驱动必须能接住模拟器摄像机按 GB/T 28181
 * 发来的 REGISTER，并用标准 MANSCDP 取回状态。
 *
 * 由 `GB28181_SIMULATOR_URL` 门控（缺省跳过），因为需要一台在跑的模拟器与可达的宿主地址：
 * 模拟器在容器里，平台驱动在宿主上，容器按 `GB28181_SIMULATOR_HOST` 回连宿主。
 */
@EnabledIfEnvironmentVariable(named = "GB28181_SIMULATOR_URL", matches = ".+")
class Gb28181SimulatorE2eTest {
    private val simulator = System.getenv("GB28181_SIMULATOR_URL")!!
    private val hostFromContainer = System.getenv("GB28181_SIMULATOR_HOST") ?: "172.17.0.1"
    // 用独立设备实例：端到端验收会改 sip_server_addr/port 并把设备指向临时端口，
    // 不能污染正式接入的那台设备（它的注册地址必须稳定指向平台监听端口）。
    private val device = System.getenv("GB28181_SIMULATOR_DEVICE") ?: "pf-e2e-gb28181-e2e"
    private val serverId = "34020000002000000001"
    private val deviceId = "34020000001320000001"
    private val password = System.getenv("GB28181_SIMULATOR_PASSWORD") ?: "pf-e2e-2026"

    /** 模拟器把设备运行态序列化成 `"state": "run"`；只做文本包含判断，不用正则。 */
    private val stateRun = "\"run\""

    // 模拟器的 uvicorn 不接受 HTTP/2 明文升级，必须显式用 HTTP/1.1。
    private val http: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(10))
        .version(HttpClient.Version.HTTP_1_1)
        .build()
    private val token = AtomicReference<String>()

    private fun call(path: String, body: String? = null, method: String = "GET"): String {
        val builder = HttpRequest.newBuilder(URI.create(simulator + path))
            .timeout(Duration.ofSeconds(30))
            .header("Authorization", "Bearer " + token.get())
        if (body != null) {
            builder.header("Content-Type", "application/json")
            builder.method(method, HttpRequest.BodyPublishers.ofString(body))
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody())
        }
        val response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString())
        check(response.statusCode() in 200..299) { "$method $path -> ${response.statusCode()} ${response.body().take(300)}" }
        return response.body()
    }

    @Test
    fun `接住模拟器摄像机的注册并读回标准状态字段`() = runBlocking<Unit> {
        val login = call("/api/v1/auth/login", """{"username":"admin","password":"admin123"}""", "POST")
        token.set(Regex("\"access_token\"\\s*:\\s*\"([^\"]+)\"").find(login)!!.groupValues[1])

        val port = freePort()
        // 设备不存在就按模板建一台，保证验收可重复且不依赖外部预置。
        runCatching {
            call("/api/v1/devices/quick-create", """
                {"template_id":"gb28181_ip_camera","name":"ProtoForge E2E gb28181","id":"$device"}
            """.trimIndent(), "POST")
        }
        // 配置用结构化拼接，不做"替换已有键"：模板里可能根本没有 sip_server_addr /
        // sip_server_port，正则替换会静默失效，设备就会注册到别处（表现为"没人注册"）。
        val config = call("/api/v1/devices/$device/config")
        val protocolConfig = """
            {"sip_server_addr":"$hostFromContainer","sip_server_port":$port,
             "sip_server_id":"$serverId","server_id":"$serverId","realm":"3402000000",
             "device_id":"$deviceId","username":"$deviceId","password":"$password",
             "register_interval":120}
        """.trimIndent().replace("\n", "")
        val updated = config.replaceFirst(
            Regex("\"protocol_config\"\\s*:\\s*\\{[^}]*\\}"),
            "\"protocol_config\":$protocolConfig",
        )
        check(updated != config || config.contains("\"protocol_config\"")) {
            "无法写入 protocol_config：${config.take(300)}"
        }
        // 设备只在启动时发一次 REGISTER，因此必须先把平台监听起来，再启动设备。
        call("/api/v1/devices/$device", updated, "PUT")
        runCatching { call("/api/v1/devices/$device/stop", "{}", "POST") }

        val connection = DeviceConnection(
            "gb28181:udp://0.0.0.0:$port?server-id=$serverId&realm=3402000000&password=$password",
            driverId = "gb28181",
            timeoutMillis = 30000,
        )
        val session = Gb28181DeviceClients.create().connect(connection)
        try {
            call("/api/v1/devices/$device/start", "{}", "POST")
            // 鉴权用户名必须等于设备国标编码：平台的 401 挑战按 username==deviceId 校验，
            // 用平台编码当用户名会被判为未授权，注册永远不完成。
            val deviceConfig = call("/api/v1/devices/$device/config")
            check(Regex("\"username\"\\s*:\\s*\"$deviceId\"").containsMatchIn(deviceConfig)) {
                "设备鉴权用户名不是设备国标编码，平台会拒绝注册：${deviceConfig.take(300)}"
            }
            // PUT 必须真的落到设备上：端口没生效时设备会注册到别处，表现为"没人注册"。
            check(Regex("\"sip_server_port\"\\s*:\\s*$port\\b").containsMatchIn(deviceConfig)) {
                "设备注册端口未生效，期望 $port：${deviceConfig.take(300)}"
            }
            // 等设备进入 run，注册报文此时才发出。
            val deadline = System.currentTimeMillis() + 60_000
            while (System.currentTimeMillis() < deadline) {
                if (call("/api/v1/devices/$device/state").contains(stateRun)) break
                Thread.sleep(500)
            }
            val readings = session.read(listOf(
                DeviceAddress("online", "Query:DeviceStatus/Online"),
                DeviceAddress("encode", "Query:DeviceStatus/Encode"),
                DeviceAddress("record", "Query:DeviceStatus/Record"),
                DeviceAddress("model", "Query:DeviceInfo/Model"),
            ))
            val byKey = readings.associateBy { it.key }
            assertEquals(true, byKey.getValue("online").value, readings.toString())
            assertEquals(true, byKey.getValue("encode").value, readings.toString())
            assertEquals(false, byKey.getValue("record").value, readings.toString())
            assertEquals("PF-CAM-100", byKey.getValue("model").value, readings.toString())
            assertTrue(readings.all { it.quality == "OK" }, readings.toString())
        } finally {
            session.close()
            // 验收自带清理：临时设备不能留在模拟器清单里，否则清单与已接入集不再一一对应。
            runCatching { call("/api/v1/devices/$device/stop", "{}", "POST") }
            runCatching { call("/api/v1/devices/$device", null, "DELETE") }
        }
    }

    private fun freePort(): Int = DatagramSocket(0, InetAddress.getByName("0.0.0.0")).use { it.localPort }
}
