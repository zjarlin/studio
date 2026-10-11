package site.addzero.iot.cjt188

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

/** 外部探针使用独立客户端已核对的水表向量，不创建或修改正式设备。 */
class Cjt188ExternalIntegrationTest {
    @Test
    fun `真实模拟器返回独立客户端核对的四个字段`() = runBlocking<Unit> {
        val url = System.getenv("CJT188_PROBE_URL")
        assumeTrue(!url.isNullOrBlank(), "未配置隔离水表探针")
        val session = Cjt188DeviceClients.create().connect(DeviceConnection(requireNotNull(url), "cjt188", 3000))
        try {
            val readings = session.read(vectors.map { DeviceAddress(it.di, it.di) })
            assertEquals(vectors.map { it.value }, readings.map { it.value })
            assertTrue(readings.all { it.quality == "OK" && it.sourceTimeMillis == null })
        } finally {
            session.close()
        }
    }
}
