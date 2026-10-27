package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.net.HttpURLConnection
import java.net.URI

/**
 * 三方读数的联调：裸 Modbus 报文、平台 PLC4X、DICS 网络调试通道读同一台从站。
 * 本机没有在跑的 DICS 后台时自动跳过，避免 CI 误报；有则必须证明三个读端数值一致。
 */
class ConsistencyDicsLiveTest {
    @Test
    fun `裸报文 平台与 DICS 对同一从站读出一致的寄存器`() {
        val base = System.getenv("DICS_NET_TOOLS_BASE") ?: DicsNetToolsProbe.DICS_DEFAULT_BASE_URL
        assumeTrue(isUp(base), "DICS 网络调试通道未运行：$base")
        ConsistencyFixture().use { fixture ->
            val spec = ProbeSpec(
                host = "127.0.0.1",
                port = fixture.port,
                unitId = 1,
                points = listOf(ProbePoint("ir2", 4, 2), ProbePoint("ir100", 4, 100)),
            )
            val report = ConsistencyProbe.compare(spec, base)
            assertEquals(listOf("modbus-raw", "iot-platform", "dics"), report.sources)
            assertTrue(report.consistent) { ConsistencyFormat.render(report) }
            assertEquals(listOf(0x4149, 0), report.rows.map { it.values.getValue("dics") })
        }
    }

    private fun isUp(base: String): Boolean = runCatching {
        val connection = URI.create("$base/api/v1/net-tools/health").toURL().openConnection() as HttpURLConnection
        connection.connectTimeout = 800
        connection.readTimeout = 800
        connection.requestMethod = "GET"
        connection.responseCode == 200
    }.getOrDefault(false)
}
