package site.addzero.studio.server

import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.application.install
import io.ktor.server.application.call
import io.ktor.server.engine.ConnectorType
import io.ktor.server.engine.EngineConnectorConfig
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.routing
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.web.Controller
import site.addzero.studio.contract.LsiCatalogEntry
import site.addzero.studio.contract.LsiCatalogEntryKind
import site.addzero.studio.server.catalog.StudioCatalogProvider
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_FORMAT_VERSION
import site.addzero.studio.runtime.MetadataContributor
import site.addzero.studio.runtime.StudioAccessPolicy
import site.addzero.studio.runtime.StudioConfig
import site.addzero.studio.runtime.StudioHostApplication
import site.addzero.studio.runtime.StudioHostApplicationConfig
import site.addzero.studio.runtime.StudioHostApplicationUpdate
import site.addzero.studio.runtime.StudioHostConfigEntry
import site.addzero.studio.runtime.StudioHostEnvironment
import tools.jackson.module.kotlin.jacksonObjectMapper

class StudioControllerTest {
    private val objectMapper = jacksonObjectMapper()

    @Test
    fun `启用后服务 React Studio 入口固定配置和元数据贡献 API`() = testApplication {
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                controller(enabled = true).install(this)
            }
        }

        val noRedirectClient = createClient {
            followRedirects = false
        }
        val rootResponse = noRedirectClient.get("/studio")
        val trailingSlashResponse = noRedirectClient.get("/studio/")
        val configResponse = client.get("/studio/config")
        val consoleConfigResponse = client.get("/console/api/config")
        val contributorResponse = client.get("/studio/api/contributors")
        val config = objectMapper.readTree(configResponse.body<String>())
        val consoleConfig = objectMapper.readTree(consoleConfigResponse.body<String>())["data"]
        val contributors = objectMapper.readTree(contributorResponse.body<String>())

        assertEquals(HttpStatusCode.Found, rootResponse.status)
        assertEquals("/console/", rootResponse.headers[HttpHeaders.Location])
        assertEquals(HttpStatusCode.Found, trailingSlashResponse.status)
        assertEquals("/console/", trailingSlashResponse.headers[HttpHeaders.Location])
        assertEquals(
            setOf(
                "contributorId",
                "applicationId",
                "displayName",
                "apiBaseUrl",
                "openApiPath",
                "editableContributorId",
                "capabilities",
                "hostApplication",
            ),
            config.propertyNames().asSequence().toSet(),
        )
        assertEquals("example-app", config["contributorId"].asString())
        assertEquals("/example-api", config["apiBaseUrl"].asString())
        assertEquals("dev", config["hostApplication"]["profile"].asString())
        assertEquals("dev", config["hostApplication"]["environments"][0]["id"].asString())
        assertEquals(
            "app.database.jdbcUrl",
            config["hostApplication"]["environments"][0]["configuration"][0]["path"].asString(),
        )
        assertEquals(config, consoleConfig)
        assertEquals(2, contributors.size())
        assertFalse(contributors[0]["editable"].asBoolean())
        assertTrue(contributors[1]["editable"].asBoolean())
    }

    @Test
    fun `Console 可更新当前宿主的约定配置`() = testApplication {
        var update: StudioHostApplicationUpdate? = null
        val applicationConfig = object : StudioHostApplicationConfig {
            override fun read(): StudioHostApplication = hostApplication()

            override fun update(command: StudioHostApplicationUpdate): StudioHostApplication {
                update = command
                return read()
            }
        }
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                StudioController(
                    config = config(enabled = true, applicationConfig = applicationConfig),
                    accessPolicy = StudioAccessPolicy { true },
                    contributors = listOf(contributor("example-app")),
                ).install(this)
            }
        }

        val response = client.put("/console/api/application-config") {
            contentType(ContentType.Application.Json)
            setBody("""{"environment":"prod","values":{"ktor.deployment.port":"49000"}}""")
        }
        val body = objectMapper.readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("prod", update?.environment)
        assertEquals("49000", update?.values?.get("ktor.deployment.port"))
        assertEquals("dev", body["data"]["profile"].asString())
    }

    @Test
    fun `生产默认不安装 Studio 路由`() = testApplication {
        application {
            installStudio(
                dataSource = UnconnectedDataSource(),
                config = config(enabled = false),
                accessPolicy = StudioAccessPolicy { false },
            )
        }

        val response = client.get("/studio")

        assertEquals(HttpStatusCode.NotFound, response.status)
    }

    @Test
    fun `访问策略保护 API 但允许加载 Console 静态壳`() = testApplication {
        var apiInvoked = false
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                val denied = StudioAccessPolicy { false }
                val apiController = testController("/write") {
                    post {
                        apiInvoked = true
                        val response = mapOf("status" to "unexpected")
                        call.respond(response)
                    }
                }
                controller(
                    enabled = true,
                    accessPolicy = denied,
                    apiControllers = listOf(apiController),
                ).install(this)
            }
        }

        val rootResponse = client.get("/studio")
        val configResponse = client.get("/studio/config")
        val apiResponse = client.post("/studio/api/write")
        val consoleResponse = client.get("/console")
        val catalogResponse = client.get("/console/api/catalog")
        val consoleConfigResponse = client.get("/console/api/config")
        val unknownConsoleApiResponse = client.get("/console/api/missing")

        assertEquals(HttpStatusCode.Forbidden, rootResponse.status)
        assertEquals(HttpStatusCode.Forbidden, configResponse.status)
        assertEquals(HttpStatusCode.Forbidden, apiResponse.status)
        assertEquals(HttpStatusCode.OK, consoleResponse.status)
        assertEquals(HttpStatusCode.Forbidden, catalogResponse.status)
        assertEquals(HttpStatusCode.Forbidden, consoleConfigResponse.status)
        assertEquals(HttpStatusCode.Forbidden, unknownConsoleApiResponse.status)
        assertFalse(apiInvoked)
    }

    @Test
    fun `宿主 Controller 安装在统一 Studio API 边界`() = testApplication {
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                val apiController = testController("/ping") {
                    get {
                        val response = mapOf("status" to "ok")
                        call.respond(response)
                    }
                }
                controller(enabled = true, apiControllers = listOf(apiController)).install(this)
            }
        }

        val response = client.get("/studio/api/ping")

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("ok", objectMapper.readTree(response.body<String>())["status"].asString())
    }

    @Test
    fun `Console Controller 安装在受保护的 Console API 边界`() = testApplication {
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                val apiController = testController("/ping") {
                    get {
                        val response = mapOf("status" to "ok")
                        call.respond(response)
                    }
                }
                controller(
                    enabled = true,
                    consoleApiControllers = listOf(apiController),
                ).install(this)
            }
        }

        val response = client.get("/console/api/ping")

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("ok", objectMapper.readTree(response.body<String>())["status"].asString())
    }

    @Test
    fun `Console 目录 API 返回统一包络和约定元数据`() = testApplication {
        var requestPath: String? = null
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                val catalogProvider = StudioCatalogProvider { request ->
                    requestPath = request.path
                    listOf(
                        LsiCatalogEntry(
                            routeKey = "studio",
                            path = "/console/studio/library",
                            kind = LsiCatalogEntryKind.SCENE,
                            name = "Studio",
                        ),
                    )
                }
                controller(enabled = true, catalogProvider = catalogProvider).install(this)
            }
        }

        val response = client.get("/console/api/catalog")
        val body = objectMapper.readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, body["code"].asInt())
        assertEquals("", body["msg"].asString())
        assertEquals("studio", body["data"][0]["routeKey"].asString())
        assertEquals("SCENE", body["data"][0]["kind"].asString())
        assertEquals("/console/api/catalog", requestPath)
    }

    @Test
    fun `Console 服务单页资源且不吞掉未知 API`() = testApplication {
        val assetPath = consoleAssetPath()
        application {
            install(ContentNegotiation) {
                jackson()
            }
            routing {
                controller(enabled = true).install(this)
            }
        }

        val rootResponse = client.get("/console")
        val trailingSlashResponse = client.get("/console/")
        val deepLinkResponse = client.get("/console/studio/api-docs")
        val assetResponse = client.get(assetPath)
        val missingApiResponse = client.get("/console/api/missing")
        val missingAssetResponse = client.get("/console/assets/missing.js")

        assertEquals(HttpStatusCode.OK, rootResponse.status)
        assertEquals(HttpStatusCode.OK, trailingSlashResponse.status)
        assertEquals(HttpStatusCode.OK, deepLinkResponse.status)
        assertEquals(HttpStatusCode.OK, assetResponse.status)
        assertEquals("no-store", rootResponse.headers[HttpHeaders.CacheControl])
        assertEquals("no-store", trailingSlashResponse.headers[HttpHeaders.CacheControl])
        assertEquals("no-store", deepLinkResponse.headers[HttpHeaders.CacheControl])
        assertEquals(
            "public, max-age=31536000, immutable",
            assetResponse.headers[HttpHeaders.CacheControl],
        )
        assertTrue(rootResponse.body<String>().contains("/console/assets/"))
        assertEquals(rootResponse.body<String>(), deepLinkResponse.body<String>())
        assertEquals(HttpStatusCode.NotFound, missingApiResponse.status)
        assertEquals(404, objectMapper.readTree(missingApiResponse.body<String>())["code"].asInt())
        assertEquals(HttpStatusCode.NotFound, missingAssetResponse.status)
    }

    @Test
    fun `使用真实监听信息生成浏览器可访问的 Console 地址`() {
        assertEquals(
            "http://localhost:49000/console/",
            connector(ConnectorType.HTTP, "0.0.0.0", 49000).consoleUrl(),
        )
        assertEquals(
            "https://example.test:443/application/console/",
            connector(ConnectorType.HTTPS, "example.test", 443).consoleUrl("/application"),
        )
        assertEquals(
            "http://[::1]:8080/console/",
            connector(ConnectorType.HTTP, "::1", 8080).consoleUrl(),
        )
        assertEquals(null, connector(ConnectorType.UNIX, "localhost", 0).consoleUrl())
    }

    private fun controller(
        enabled: Boolean,
        accessPolicy: StudioAccessPolicy = StudioAccessPolicy { true },
        apiControllers: List<Controller> = emptyList(),
        catalogProvider: StudioCatalogProvider = StudioCatalogProvider.EMPTY,
        consoleApiControllers: List<Controller> = emptyList(),
    ): StudioController = StudioController(
        config = config(enabled),
        accessPolicy = accessPolicy,
        contributors = listOf(
            contributor("example-library"),
            contributor("example-app", requires = listOf("example-library")),
        ),
        apiControllers = apiControllers,
        catalogProvider = catalogProvider,
        consoleApiControllers = consoleApiControllers,
    )

    private fun testController(
        routeKey: String,
        endpoints: Route.() -> Unit,
    ): Controller = object : Controller {
        override val routeKey = routeKey

        override fun Route.installEndpoints() {
            endpoints()
        }
    }

    private fun config(
        enabled: Boolean,
        applicationConfig: StudioHostApplicationConfig = testApplicationConfig(),
    ): StudioConfig = StudioConfig(
        contributorId = "example-app",
        applicationId = "example-app",
        displayName = "Example Application",
        apiBaseUrl = "/example-api",
        openApiPath = "/example-api/openapi.json",
        capabilities = setOf("metadata", "api-docs"),
        hostApplicationConfig = applicationConfig,
        enabled = enabled,
    )

    private fun testApplicationConfig(): StudioHostApplicationConfig = object : StudioHostApplicationConfig {
        override fun read(): StudioHostApplication = hostApplication()

        override fun update(command: StudioHostApplicationUpdate): StudioHostApplication = read()
    }

    private fun hostApplication(): StudioHostApplication =
        StudioHostApplication(
            profile = "dev",
            identityMode = "LOCAL",
            environments = listOf(
                StudioHostEnvironment(
                    id = "dev",
                    active = true,
                    editable = true,
                    configuration = listOf(
                        StudioHostConfigEntry(
                            path = "app.database.jdbcUrl",
                            value = "jdbc:postgresql://localhost/example",
                            environmentVariable = "DB_JDBC_URL",
                            configured = true,
                        ),
                    ),
                ),
            ),
        )

    private fun contributor(
        id: String,
        requires: List<String> = emptyList(),
    ): MetadataContributor = MetadataContributor(
        formatVersion = METADATA_CONTRIBUTOR_FORMAT_VERSION,
        id = id,
        migrationLocation = "classpath:db/studio/metadata/$id",
        requires = requires,
    )

    private fun connector(type: ConnectorType, host: String, port: Int): EngineConnectorConfig =
        object : EngineConnectorConfig {
            override val type: ConnectorType = type
            override val host: String = host
            override val port: Int = port
        }

    private fun consoleAssetPath(): String {
        val index = requireNotNull(javaClass.classLoader.getResource("console/index.html")) {
            "server 主制品缺少 Console UI"
        }.readText()
        return requireNotNull(
            Regex("(?:src|href)=\\\"([^\\\"]+\\.(?:js|css))\\\"").find(index)?.groupValues?.get(1)?.let {
                if (it.startsWith("/console/")) it else "/console/${it.trimStart('/')}"
            },
        ) {
            "Console UI index 没有引用构建资源"
        }
    }
}
