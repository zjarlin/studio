package site.addzero.starter.controller

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.koin.dsl.module
import org.koin.ktor.plugin.Koin
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.lowcode.CrudController
import site.addzero.platform.lowcode.ServiceImpl
import site.addzero.platform.web.Controller
import site.addzero.platform.web.DevelopmentController
import site.addzero.platform.web.configurePlatformWeb
import io.ktor.server.response.respond
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.web.ApiRoutePrefix
import site.addzero.starter.web.ApiRoutingConfigSpi

class BusinessControllerConfigSpiTest {
    @Test
    fun `CRUD Controller 通过通用类型统一参与路由装配`() {
        assertEquals(
            listOf(DictionaryController, ExampleCrudController),
            mergeResolvedControllers(
                controllers = listOf(DictionaryController),
                crudControllers = listOf(ExampleCrudController),
                developmentControllers = emptyList(),
            ),
        )
    }

    @Test
    fun `业务 Controller 统一安装到配置的 API 前缀`() = testApplication {
        application {
            install(Koin) {
                modules(
                    module {
                        single<Controller> { DictionaryController }
                    },
                )
            }
            configurePlatformWeb()
            BusinessControllerStarter(
                config = StubBusinessControllerConfigSpi(),
                apiRoutingConfig = StubApiRoutingConfigSpi,
            ).install(this)
        }

        val prefixed = jacksonObjectMapper().readTree(
            client.get("/admin-api/system/dict-data/simple-list").body<String>(),
        )
        val unprefixed = jacksonObjectMapper().readTree(
            client.get("/system/dict-data/simple-list").body<String>(),
        )

        assertEquals(0, prefixed["code"].asInt())
        assertEquals(1, prefixed["data"].size())
        assertEquals(404, unprefixed["code"].asInt())
    }

    @Test
    fun `业务 Controller 是否启用数据库由统一 SPI 决定`() {
        val disabled = ApplicationConfigBusinessControllerConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = null),
        )
        val enabled = ApplicationConfigBusinessControllerConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
        )

        assertEquals(false, disabled.databaseEnabled)
        assertEquals(true, enabled.databaseEnabled)
    }

    @Test
    fun `工作台启用和开发免认证分别配置`() {
        val development = ApplicationConfigBusinessControllerConfigSpi(
            MapApplicationConfig(
                "app.profile.active" to "dev",
                "app.lowcodeStudio.enabled" to "true",
            ),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
        )
        val production = ApplicationConfigBusinessControllerConfigSpi(
            MapApplicationConfig(
                "app.profile.active" to "prod",
                "app.lowcodeStudio.enabled" to "true",
            ),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
        )

        assertEquals(true, development.lowcodeStudioEnabled)
        assertEquals(true, development.developmentMode)
        assertEquals(true, production.lowcodeStudioEnabled)
        assertEquals(false, production.developmentMode)
    }

    @Test
    fun `生产环境使用受保护的工作台路由形态`() = testApplication {
        application {
            install(Koin) {
                modules(module { single<DevelopmentController> { StudioController } })
            }
            configurePlatformWeb()
            BusinessControllerStarter(
                config = StubBusinessControllerConfigSpi(lowcodeStudioEnabled = true),
                apiRoutingConfig = StubApiRoutingConfigSpi,
            ).install(this)
        }

        val response = jacksonObjectMapper().readTree(client.get("/admin-api/studio-mode").body<String>())

        assertEquals("production", response["data"]["mode"].asString())
    }

    @Test
    fun `开发环境使用免认证工作台路由形态`() = testApplication {
        application {
            install(Koin) {
                modules(module { single<DevelopmentController> { StudioController } })
            }
            configurePlatformWeb()
            BusinessControllerStarter(
                config = StubBusinessControllerConfigSpi(
                    lowcodeStudioEnabled = true,
                    developmentMode = true,
                ),
                apiRoutingConfig = StubApiRoutingConfigSpi,
            ).install(this)
        }

        val response = jacksonObjectMapper().readTree(client.get("/admin-api/studio-mode").body<String>())

        assertEquals("development", response["data"]["mode"].asString())
    }
}

private data class StubBusinessControllerConfigSpi(
    override val databaseEnabled: Boolean = true,
    override val lowcodeStudioEnabled: Boolean = false,
    override val developmentMode: Boolean = false,
) : BusinessControllerConfigSpi

private object StubApiRoutingConfigSpi : ApiRoutingConfigSpi {
    override val prefix: ApiRoutePrefix = ApiRoutePrefix.parse("/admin-api")
}

private object DictionaryController : Controller {
    override val routeKey: String = "/system/dict-data"

    override fun Route.installEndpoints() {
        get("/simple-list") {
            val response = listOf(mapOf("label" to "启用", "value" to "1"))
            call.respond(response)
        }
    }
}

private object StudioController : DevelopmentController {
    override val routeKey: String = "/studio-mode"

    override fun install(route: Route) {
        route.get("/studio-mode") {
            val response = mapOf("mode" to "production")
            call.respond(response)
        }
    }

    override fun installForDevelopment(route: Route) {
        route.get("/studio-mode") {
            val response = mapOf("mode" to "development")
            call.respond(response)
        }
    }
}

private data class ExampleEntity(
    val id: Long,
)

private object ExampleCrudController : CrudController<ExampleEntity> {
    override val service = ExampleEntityService()
    override val routeKey: String = "/example"
}

private class ExampleEntityService : ServiceImpl<ExampleEntity>()

private class StubDatabaseConfigSpi(
    override val database: DatabaseConfig?,
) : DatabaseConfigSpi {
    override val configurationPath: String = "test.database"
}

private fun testDatabaseConfig() = DatabaseConfig(
    jdbcUrl = "jdbc:postgresql://localhost:5432/test",
    username = "test",
    password = "test",
    driverClassName = "org.postgresql.Driver",
)
