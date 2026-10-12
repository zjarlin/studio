package site.addzero.iot.mewtocol

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

/** 指向隔离 ProtoForge 模拟器时启用；未配置则跳过，不作为覆盖依据。 */
class MewtocolExternalIntegrationTest {
    private val client = MewtocolDeviceClients.create()

    @Test
    fun `真实模拟器读取固定字区与触点`() = runBlocking<Unit> {
        val url = System.getenv("MEWTOCOL_PROBE_URL")
        assumeTrue(!url.isNullOrBlank(), "未配置 MEWTOCOL_PROBE_URL")
        val session = client.connect(DeviceConnection(url, "mewtocol", 5000))
        try {
            val readings = session.read(listOf(
                DeviceAddress("production_counter", "DT0:UINT16"),
                DeviceAddress("line_speed", "DT1:UINT16"),
                DeviceAddress("temperature", "DT10:FLOAT32"),
                DeviceAddress("recipe_no", "DT20:UINT16"),
                DeviceAddress("run_flag", "R0:BOOL"),
            ))
            assertTrue(readings.all { it.quality == "OK" }, readings.toString())
            assertTrue((readings[0].value as Number).toInt() >= 0)
            assertTrue((readings[1].value as Number).toDouble() in 800.0..1450.0, readings[1].value.toString())
            assertTrue((readings[2].value as Number).toDouble() in 30.0..85.0, readings[2].value.toString())
            assertEquals(1, (readings[3].value as Number).toInt())
            assertEquals(true, readings[4].value)
        } finally {
            session.close()
        }
    }
}
