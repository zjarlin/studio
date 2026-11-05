package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.time.LocalDateTime

class ComponentProtocolIntegrationTest {
    @Test
    fun `产品协议模板经设备连接向导保存重启后映射仍存在`(@TempDir directory: Path) {
        val database = DatabaseConfig("jdbc:sqlite:${directory.resolve("setup.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        val product = AssemblyOwner(AssemblyKind.PRODUCT, "1")
        val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
        DatabaseRuntime.createDataSource(database).use { source ->
            DatabaseRuntime.migrate(source, database)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), database,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            client.save(IotProduct { id = 1; name = "Example product"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 2; name = "Example device"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("meter",
                """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Meter","properties":{"temperature":{"type":"number","readOnly":true}}}"""))
            val profile = ComponentProtocolConfiguration("example", "example", listOf(ComponentPropertyConfiguration("temperature", "temperature")))
            val template = services.writer.save(product, AssemblyConfiguration("0", components = listOf(
                ComponentConfiguration(key = "meter", instanceKey = "main", title = "Meter", modelId = model.id, protocol = profile))))
            val draft = services.writer.applyProduct(device, ProductAssemblyInput("1", "0"))
            assertTrue(draft.configuration.connections.isEmpty())
            assertEquals(profile, draft.configuration.components.single().protocol)
            assertNotEquals(template.configuration.components.single().id, draft.configuration.components.single().id)
            val site = ConnectionConfiguration("draft:site", "Site", "example", "example", "example://site")
            val saved = services.writer.save(device, draft.configuration.copy(
                components = draft.configuration.components.map { it.copy(connectionId = site.id) }, connections = listOf(site)))
            assertEquals(saved.configuration.connections.single().id, saved.configuration.components.single().connectionId)
            assertEquals("meter.main.temperature", saved.configuration.properties.single().key)
            assertFalse(saved.configuration.enabled)
            assertThrows(IllegalArgumentException::class.java) {
                services.writer.save(device, saved.configuration.copy(connections = listOf(saved.configuration.connections.single().copy(protocolCode = "other"))))
            }
            assertEquals(saved.revision, services.reader.get(device).revision)
        }
        DatabaseRuntime.createDataSource(database).use { source ->
            DatabaseRuntime.migrate(source, database)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val saved = services.reader.get(device)
            assertEquals("example", saved.configuration.components.single().protocol?.protocolCode)
            assertEquals(saved.configuration.connections.single().id, saved.configuration.properties.single().connectionId)
            assertTrue(services.reader.get(product).configuration.connections.isEmpty())
        }
    }
}
