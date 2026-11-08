package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.iot.runtime.PropertySample
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.time.Instant
import java.time.LocalDateTime

/**
 * 现场网关会稳定丢某一两个块：采集状态必须区分「部分点位异常」与「整轮失败」。
 *
 * 全坏才算 ERROR，并让退避真正生效；只是个别块坏时保持可用状态与最近成功时间，
 * 否则报警会把真正离线的设备淹没掉。
 */
class TelemetryStateTest {
    @Test
    fun `部分点位异常记降级 全部异常才记失败`(@TempDir directory: Path) {
        val config = DatabaseConfig(
            "jdbc:sqlite:${directory.resolve("state.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1,
        )
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(
                DatabaseRuntime.createConnectionManager(source), config, services.context,
                draftInterceptors = listOf(IotNodeDraftInterceptor()),
            )
            client.save(IotProduct { id = 11; name = "钢化炉"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 12; name = "钢化炉设备"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(
                ModelPublishInput(
                    "furnace",
                    """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"钢化炉",
                       "properties":{"core":{"type":"number"},"meter":{"type":"number"}}}""",
                ),
            )
            val owner = AssemblyOwner(AssemblyKind.DEVICE, "12")
            val view = services.writer.save(
                owner,
                AssemblyConfiguration(
                    "0", model.id, "11",
                    connections = listOf(ConnectionConfiguration("draft:main", "网关", "example", "example", "example://localhost")),
                    properties = listOf(
                        PropertyConfiguration(key = "core", connectionId = "draft:main", readAddress = "core"),
                        PropertyConfiguration(key = "meter", connectionId = "draft:main", readAddress = "meter"),
                    ),
                    enabled = true,
                ),
            )
            val connectionId = requireNotNull(view.configuration.connections.single().id)
            val properties = view.configuration.properties.associateBy { it.key }
            val at = Instant.now()

            services.telemetry.append(
                view, connectionId,
                listOf(
                    PropertySample(requireNotNull(properties.getValue("core").id), "core", 42L, 42L, "OK"),
                    // 电表块被网关丢掉：只有这一个点坏，其余照常。
                    PropertySample(requireNotNull(properties.getValue("meter").id), "meter", null, null, "NO_RESPONSE", error = "设备连接中断"),
                ),
                at.plusSeconds(10), 0,
            )
            val degraded = services.queries.status(owner).single()
            assertEquals("DEGRADED", degraded.state)
            assertNotNull(degraded.lastSuccessAt, "部分成功仍要保留最近成功时间")
            assertEquals("NO_RESPONSE", services.queries.latest(owner).single { it.sample.key == "meter" }.sample.quality)
            assertEquals("OK", services.queries.latest(owner).single { it.sample.key == "core" }.sample.quality)

            services.telemetry.append(
                view, connectionId,
                listOf(
                    PropertySample(requireNotNull(properties.getValue("core").id), "core", null, null, "NO_RESPONSE", error = "设备连接中断"),
                    PropertySample(requireNotNull(properties.getValue("meter").id), "meter", null, null, "NO_RESPONSE", error = "设备连接中断"),
                ),
                at.plusSeconds(30), 1,
            )
            val failed = services.queries.status(owner).single()
            assertEquals("ERROR", failed.state)
            // 全坏时不能把最近成功时间清掉或刷新成本次时间。
            assertEquals(degraded.lastSuccessAt, failed.lastSuccessAt)
            assertNull(failed.error?.takeIf { it.isBlank() })
        }
    }
}
