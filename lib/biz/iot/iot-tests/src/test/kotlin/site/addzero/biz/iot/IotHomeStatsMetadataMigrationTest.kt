package site.addzero.biz.iot
import site.addzero.iot.driver.*

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotHomeStatsMetadataMigrationTest {
    @Test
    fun `IoT 首页状态统计契约由版本化元数据完整声明`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'iotDeviceStatusCount'")
        assertContains(sql, "'DeviceStatusCountView'")
        assertContains(sql, "\"path\": \"/iot/home/statusCount\"")
        assertContains(sql, "\"callContext\": true")
        listOf("total", "state0", "state1", "state2", "state3", "state4").forEach { field ->
            assertContains(sql, "\"name\":\"$field\"")
        }
        assertContains(sql, "\"typeRef\": {\"dtoCode\": \"iotDeviceStatusCount\"}")
        assertContains(sql, "feature ->> 'packageName' = 'site.addzero.biz.iot.stats'")
        assertContains(sql, "SELECT 'iotDeviceStatusCount'")
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260818_210100__iot_home_status_dto.sql"
