package site.addzero.biz.iot.assembly

import io.ktor.client.request.delete
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.web.configurePlatformWeb
import java.nio.file.Path
import java.time.LocalDateTime

class ModelDeletionTest {
    private val document = """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Meter","properties":{"temperature":{"type":"number"}}}"""

    @Test
    fun `删除未引用版本后列表消失且版本号不复用`(@TempDir directory: Path) = testApplication {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("delete.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            val first = services.models.publish(ModelPublishInput("meter", document))
            val second = services.models.publish(ModelPublishInput("meter", document))
            application {
                configurePlatformWeb()
                routing { services.controller().install(this, AssemblyKind.PRODUCT) }
            }
            val response = client.delete("/assembly/models/${second.id}")
            assertEquals(0, services.mapper.readTree(response.bodyAsText())["code"].asInt())
            assertEquals(listOf(first.id), services.models.list(latestOnly = true).map { it.id })
            assertEquals(3, services.models.publish(ModelPublishInput("meter", document)).version)
            assertThrows(ValidationException::class.java) { services.models.delete(second.id) }
        }
    }

    @Test
    fun `使用中和跨租户模型不能删除解除引用后才能删除`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("references.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            val shared = services.models.publish(ModelPublishInput("shared", document))
            services.context.tenant = 1
            val sql = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            sql.save(IotProduct { id = 1; name = "Example"; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("meter", document))
            val owner = AssemblyOwner(AssemblyKind.PRODUCT, "1")
            val saved = services.writer.save(owner, AssemblyConfiguration("0", modelId = model.id,
                components = listOf(ComponentConfiguration(key = "meter", instanceKey = "main", title = "Meter", modelId = model.id))))
            assertEquals(2, services.models.list().single { it.id == model.id }.referenceCount)
            assertThrows(ValidationException::class.java) { services.models.delete(model.id) }
            assertThrows(ValidationException::class.java) { services.models.delete(shared.id) }
            services.context.tenant = 2
            assertThrows(ValidationException::class.java) { services.models.delete(model.id) }
            services.context.tenant = 1
            services.writer.save(owner, saved.configuration.copy(modelId = null, components = emptyList()))
            assertEquals(0, services.models.list().single { it.id == model.id }.referenceCount)
            services.models.delete(model.id)
            assertTrue(services.models.list().none { it.id == model.id })
            assertThrows(ValidationException::class.java) {
                services.writer.save(owner, services.reader.get(owner).configuration.copy(modelId = model.id))
            }
        }
    }
}
