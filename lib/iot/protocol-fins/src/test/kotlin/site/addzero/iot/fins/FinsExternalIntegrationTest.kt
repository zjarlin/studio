package site.addzero.iot.fins

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

/** 由验收环境提供真实独立服务；默认测试不依赖现场网络。 */
@EnabledIfEnvironmentVariable(named = "FINS_PROBE_HOST", matches = ".+")
class FinsExternalIntegrationTest {
    @Test
    fun `真实服务的 TCP 与 UDP 值均匹配独立 SDK 验收向量`() = runBlocking<Unit> {
        val host = System.getenv("FINS_PROBE_HOST")
        val port = System.getenv("FINS_PROBE_PORT").toInt()
        val position = System.getenv("FINS_PROBE_POSITION")?.toDouble() ?: 12.5
        val running = System.getenv("FINS_PROBE_RUNNING")?.toBooleanStrict() ?: true
        val expected = listOf(1, position, 50.25, 33.75, 1.25, running, -2, 54321, -7.25)
        val addresses = listOf("D0:UINT16", "D10:FLOAT32", "D12:FLOAT32", "D14:FLOAT32", "D20:FLOAT32",
            "CIO100.3:BOOL", "D100:INT16", "D101:UINT16", "D104:FLOAT64")
        val client = FinsDeviceClients.create()
        for (transport in listOf("tcp", "udp")) {
            val session = client.connect(DeviceConnection("fins:$transport://$host:$port", "fins", 2000))
            try {
                val result = session.read(addresses.mapIndexed { index, address -> DeviceAddress("point$index", address) })
                assertTrue(result.all { it.quality == "OK" }, result.toString())
                assertEquals(expected, result.map { it.value })
            } finally {
                session.close()
            }
        }
    }
}
