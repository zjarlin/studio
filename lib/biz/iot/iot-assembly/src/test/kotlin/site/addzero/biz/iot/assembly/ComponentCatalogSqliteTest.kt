package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.time.LocalDateTime

/** 桌面库（SQLite）也支持组件库：组件 = 协议 + 物模型，装配只引用组件标识。 */
class ComponentCatalogSqliteTest {
    private val document =
        """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"三相电表","properties":{"voltage":{"type":"number","readOnly":false}}}"""

    @Test
    fun `组件库在桌面库上可创建并驱动装配`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("catalog.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(
                DatabaseRuntime.createConnectionManager(source), config, services.context,
                draftInterceptors = listOf(IotNodeDraftInterceptor()),
            )
            client.save(IotProduct { id = 1; name = "钢化炉"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 2; name = "1号钢化炉"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("meter", document))
            val entry = services.catalog.save(
                ComponentCatalogInput(
                    modelId = model.id,
                    protocol = AssemblyProtocolConfiguration(
                        "example", "example",
                        listOf(ProtocolPointConfiguration("voltage", readAddress = "40001")),
                    ),
                ),
            )
            assertEquals("example-meter", entry.key)
            assertEquals("三相电表", entry.title)

            val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
            val view = services.writer.save(
                device,
                AssemblyConfiguration(
                    "0", modelId = model.id,
                    connections = listOf(ConnectionConfiguration("draft:main", "现场", "example", "example", "example://device")),
                    components = listOf(
                        ComponentConfiguration(catalogId = entry.id, key = "", instanceKey = "", title = "", modelId = "", connectionId = "draft:main"),
                    ),
                ),
            )
            assertEquals("instance1", view.configuration.components.single().instanceKey)
            assertEquals("example-meter.instance1.voltage", view.configuration.properties.single().key)
            assertThrows(site.addzero.platform.core.ValidationException::class.java) { services.catalog.delete(entry.id) }
        }
    }
}
