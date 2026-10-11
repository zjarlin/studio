package site.addzero.iot.dlt645

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

/** 在独立 ProtoForge 服务上验证与 Python SDK 相同的点位。 */
@EnabledIfEnvironmentVariable(named = "DLT645_PROBE_URL", matches = ".+")
class Dlt645ExternalIntegrationTest {
    @Test
    fun `真实电表服务与独立 SDK 向量一致`() = runBlocking<Unit> {
        val client = Dlt645DeviceClients.create()
        val session = client.connect(DeviceConnection(System.getenv("DLT645_PROBE_URL"), "dlt645", 2000))
        try {
            val readings = session.read(vectors.map { DeviceAddress(it.di, it.di) })
            assertTrue(readings.all { it.quality == "OK" }, readings.toString())
            assertEquals(vectors.map { it.value }, readings.map { it.value })
        } finally {
            session.close()
        }
    }
}
