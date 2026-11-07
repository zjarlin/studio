package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.core.LoginPrincipal
import org.babyfish.jimmer.sql.kt.KSqlClient
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.time.LocalDateTime

class CoreProtocolIntegrationTest {
    @Test
    fun `单体设备只用本体协议即可配置点位并启用采集`(@TempDir directory: Path) {
        withDatabase(directory) { services, client ->
            val model = services.models.publish(ModelPublishInput("kiln", """
                {"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Kiln",
                 "properties":{"temperature":{"type":"number","readOnly":false}}}
            """.trimIndent()))
            // 设备仍须归属产品（产品是模板来源）；单体资产只是不必再虚构部件。
            client.save(IotProduct { id = 1; name = "钢化炉产品"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 2; name = "22Z钢化炉"; status = 1; createTime = LocalDateTime.now() })
            val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
            val site = ConnectionConfiguration("draft:site", "现场 PLC", "example", "example", "example://plc")
            val profile = AssemblyProtocolConfiguration("example", "example",
                listOf(ProtocolPointConfiguration("temperature", readAddress = "0x10", writeAddress = "0x10")))
            val saved = services.writer.save(device, AssemblyConfiguration("0", modelId = model.id, productId = "1",
                connections = listOf(site), protocol = profile, connectionId = site.id, enabled = true))
            assertTrue(saved.configuration.components.isEmpty())
            assertTrue(saved.configuration.enabled)
            val point = saved.configuration.properties.single()
            assertEquals("temperature", point.key)
            assertEquals(saved.configuration.connections.single().id, point.connectionId)
            assertEquals("0x10", point.readAddress)
            assertEquals(profile, saved.configuration.protocol)
            assertEquals(saved.configuration.connections.single().id, saved.configuration.connectionId)
            assertEquals(setOf("temperature"), services.reader.plan(services.reader.get(device)).model.properties.map { it.key }.toSet())
        }
        // 重启后本体协议仍在，说明模板落库而不是只存在响应里。
        withDatabase(directory) { services, _ ->
            val saved = services.reader.get(AssemblyOwner(AssemblyKind.DEVICE, "2"))
            assertEquals("example", saved.configuration.protocol?.protocolCode)
            assertEquals("temperature", saved.configuration.properties.single().key)
        }
    }

    @Test
    fun `产品本体模板应用到设备后不携带现场连接`(@TempDir directory: Path) {
        withDatabase(directory) { services, client ->
            val model = services.models.publish(ModelPublishInput("kiln", """
                {"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Kiln",
                 "properties":{"temperature":{"type":"number","readOnly":true}}}
            """.trimIndent()))
            client.save(IotProduct { id = 1; name = "钢化炉产品"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 2; name = "22Z钢化炉"; status = 1; createTime = LocalDateTime.now() })
            val profile = AssemblyProtocolConfiguration("example", "example",
                listOf(ProtocolPointConfiguration("temperature", readAddress = "0x10")))
            services.writer.save(AssemblyOwner(AssemblyKind.PRODUCT, "1"),
                AssemblyConfiguration("0", modelId = model.id, protocol = profile))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
            val applied = services.writer.applyProduct(device, ProductAssemblyInput("1", "0"))
            assertEquals(profile, applied.configuration.protocol)
            assertNull(applied.configuration.connectionId)
            assertTrue(applied.configuration.properties.isEmpty())
            // 产品本体带现场连接是非法的：模板不允许保存端点或凭据。
            assertThrows(IllegalArgumentException::class.java) {
                services.writer.save(AssemblyOwner(AssemblyKind.PRODUCT, "1"), AssemblyConfiguration("1",
                    modelId = model.id, protocol = profile, connectionId = "draft:site",
                    connections = listOf(ConnectionConfiguration("draft:site", "现场", "example", "example", "example://plc"))))
            }
        }
    }

    @Test
    fun `变更所属项目只改资产归属并推进装配修订`(@TempDir directory: Path) {
        withDatabase(directory) { services, client ->
            services.context.principal = LoginPrincipal(1, 1, 1, setOf("*:*"), emptySet())
            client.save(IotProduct { id = 1; name = "钢化炉产品"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 2; name = "22Z钢化炉"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("kiln", """
                {"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Kiln",
                 "properties":{"temperature":{"type":"number","readOnly":true}}}
            """.trimIndent()))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
            val before = services.writer.save(device, AssemblyConfiguration("0", modelId = model.id))
            createProject(services, 100, "天津北玻")
            val result = services.mover.move(AssemblyKind.DEVICE, AssetProjectChangeInput("2", "100"))
            assertEquals("100", result.projectId)
            assertNull(result.previousProjectId)
            val after = services.reader.get(device)
            assertEquals(before.configuration.modelId, after.configuration.modelId)
            assertTrue(after.revision.toLong() > before.revision.toLong())
        }
    }

    private fun withDatabase(directory: Path, block: (AssemblyTestServices, KSqlClient) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("core.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            block(services, client)
        }
    }

    private fun createProject(services: AssemblyTestServices, id: Long, name: String) {
        services.database.transaction { connection ->
            connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (?,?,'PROJECT',${connection.nowSql},1)", id, name)
            connection.execute("INSERT INTO iot_project_do_user_mapping(iot_project_do_id,user_id) VALUES (?,1)", id)
        }
    }
}
