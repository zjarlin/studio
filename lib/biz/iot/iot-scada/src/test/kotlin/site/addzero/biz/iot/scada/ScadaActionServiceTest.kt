package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyConfiguration
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.AssemblyReader
import site.addzero.biz.iot.assembly.AssemblyTestClient
import site.addzero.biz.iot.assembly.AssemblyWriter
import site.addzero.biz.iot.assembly.ComponentCatalog
import site.addzero.biz.iot.assembly.ConnectionConfiguration
import site.addzero.biz.iot.assembly.ModelDocumentStore
import site.addzero.biz.iot.assembly.ModelPublishInput
import site.addzero.biz.iot.assembly.PropertyConfiguration
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.reader.DeviceClients
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import site.addzero.iot.runtime.DeviceSessionRegistry
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ScadaActionServiceTest {
    @Test
    fun `设备动作复用装配写入并拒绝其他项目设备`(@TempDir directory: Path) {
        val client = AssemblyTestClient()
        fixture(directory, client) { services ->
            services.configureDevice()

            val result = runBlocking {
                services.actions().execute(
                    "10",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.WRITE_DEVICE,
                        target = "99.temperature",
                        value = 27,
                    ),
                )
            }

            assertEquals("COMPLETED", result.status)
            assertEquals(1, client.writes)
            assertEquals(27, client.value)
            assertFailsWith<AuthorizationException> {
                runBlocking {
                    services.actions().execute(
                        "10",
                        ScadaRuntimeActionInput(
                            ScadaRuntimeActionType.WRITE_DEVICE,
                            target = "88.temperature",
                            value = 30,
                        ),
                    )
                }
            }
            assertEquals(1, client.writes)
        }
    }

    @Test
    fun `图形交互输入由服务端画面绑定解析并复核安全区`(@TempDir directory: Path) {
        val client = AssemblyTestClient()
        fixture(directory, client) { services ->
            services.configureDevice()
            services.store.saveDrawings(
                "10",
                ScadaDrawingSave(
                    expectedRevision = "0",
                    views = listOf(mapOf(
                        "id" to "process",
                        "name" to "工艺画面",
                        "width" to 1440,
                        "height" to 900,
                        "scadaDrawing" to mapOf(
                            "nodes" to emptyList<Any>(),
                            "connections" to emptyList<Any>(),
                            "shapes" to listOf(
                                mapOf(
                                    "id" to "setpoint",
                                    "kind" to "rectangle",
                                    "binding" to mapOf("deviceId" to "99", "key" to "temperature"),
                                    "input" to mapOf(
                                        "mode" to "slider", "valueType" to "number",
                                        "minimum" to 0, "maximum" to 100, "step" to 0.5,
                                        "safeMinimum" to 10, "safeMaximum" to 90,
                                        "direction" to "horizontal", "travel" to 240,
                                        "priority" to 80, "confirm" to true,
                                    ),
                                ),
                            ),
                        ),
                    ),),
                    layout = emptyMap(),
                ),
            )

            val result = runBlocking {
                services.actions().execute(
                    "10",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.WRITE_INPUT,
                        value = 27.24,
                        screenCode = "process",
                        shapeId = "setpoint",
                        security = ScadaSecurityRequest("POINT", "write", "process:setpoint"),
                    ),
                )
            }
            assertEquals(27.0, client.value)
            assertEquals(80, result.priority)
            assertFailsWith<ValidationException> {
                runBlocking {
                    services.actions().execute(
                        "10",
                        ScadaRuntimeActionInput(
                            ScadaRuntimeActionType.WRITE_INPUT,
                            value = 9,
                            screenCode = "process",
                            shapeId = "setpoint",
                            security = ScadaSecurityRequest("POINT", "write", "process:setpoint"),
                        ),
                    )
                }
            }
            assertEquals(1, client.writes)
            assertFailsWith<ValidationException> {
                runBlocking {
                    services.actions().execute(
                        "10",
                        ScadaRuntimeActionInput(
                            ScadaRuntimeActionType.WRITE_INPUT,
                            value = 20,
                            screenCode = "process",
                            shapeId = "setpoint",
                            security = ScadaSecurityRequest("WINDOW", "write", "process:setpoint"),
                        ),
                    )
                }
            }
            assertFailsWith<ValidationException> {
                runBlocking {
                    services.actions().execute(
                        "10",
                        ScadaRuntimeActionInput(
                            ScadaRuntimeActionType.WRITE_INPUT,
                            value = 20,
                            screenCode = "process",
                            shapeId = "missing",
                            security = ScadaSecurityRequest("POINT", "write", "process:missing"),
                        ),
                    )
                }
            }
        }
    }

    @Test
    fun `流程与 HTTP 动作统一经过项目动作服务`(@TempDir directory: Path) = fixture(directory) { services ->
        services.store.saveResource(
            "10",
            ScadaResourceSave(
                expectedRevision = "0",
                code = "event_flow",
                name = "事件流程",
                kind = "FLOW",
                content = mapOf(
                    "version" to 1,
                    "nodes" to listOf(
                        mapOf(
                            "nodeId" to "inject",
                            "type" to "INJECT",
                            "name" to "注入",
                            "config" to mapOf("variable" to "result", "value" to 42),
                        ),
                    ),
                    "connections" to emptyList<Any>(),
                ),
            ),
        )

        val flow = runBlocking {
            services.actions().execute(
                "10",
                ScadaRuntimeActionInput(ScadaRuntimeActionType.RUN_FLOW, flowKey = "event_flow"),
            )
        }
        assertEquals(42, (flow.output as ScadaFlowRunView).outputs["result"])

        services.store.saveResource(
            "10",
            ScadaResourceSave(
                expectedRevision = "0",
                code = "event_script",
                name = "事件脚本",
                kind = "SCRIPT",
                content = mapOf("source" to "result = 42"),
            ),
        )
        val script = runBlocking {
            services.actions().execute(
                "10",
                ScadaRuntimeActionInput(
                    ScadaRuntimeActionType.RUN_SCRIPT,
                    scriptCode = "event_script",
                ),
            )
        }
        assertEquals(42, (script.output as Map<*, *>)["result"])
        assertFailsWith<AuthorizationException> {
            runBlocking {
                services.actions().execute(
                    "20",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.RUN_SCRIPT,
                        scriptCode = "event_script",
                    ),
                )
            }
        }

        assertFailsWith<ValidationException> {
            runBlocking {
                services.actions().execute(
                    "10",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.HTTP_REQUEST,
                        target = "https://example.invalid/hook",
                        value = mapOf("alarm" to true),
                    ),
                )
            }
        }

        var captured: ScadaHttpRequest? = null
        val http = object : ScadaHttpActionGateway {
            override suspend fun send(request: ScadaHttpRequest): ScadaHttpActionResponse {
                captured = request
                return ScadaHttpActionResponse(204, "")
            }
        }
        val response = runBlocking {
            services.actions(http).execute(
                "10",
                ScadaRuntimeActionInput(
                    ScadaRuntimeActionType.HTTP_REQUEST,
                    target = "https://example.invalid/hook",
                    value = mapOf("alarm" to true),
                ),
            )
        }
        assertEquals(204, (response.output as ScadaHttpActionResponse).status)
        assertEquals("POST", captured?.method)
        assertEquals("https://example.invalid/hook", captured?.url)
        assertEquals("{\"alarm\":true}", captured?.body)
    }

    @Test
    fun `HTTP_REQUEST 可引用接口资产并替换 URL 头与体变量`(@TempDir directory: Path) {
        fixture(directory) { services ->
            services.store.saveResource(
                "10",
                ScadaResourceSave(
                    expectedRevision = "0",
                    code = "alarm_hook",
                    name = "报警回调",
                    kind = "API",
                    content = mapOf(
                        "method" to "POST",
                        "url" to "https://example.test/hook/{{deviceId}}",
                        "headers" to mapOf("X-Trace" to "{{trace}}"),
                        "body" to "{\"active\":{{active}}}",
                    ),
                ),
            )
            var captured: ScadaHttpRequest? = null
            val http = object : ScadaHttpActionGateway {
                override suspend fun send(request: ScadaHttpRequest): ScadaHttpActionResponse {
                    captured = request
                    return ScadaHttpActionResponse(200, "{\"ok\":true}")
                }
            }
            val result = runBlocking {
                services.actions(http).execute(
                    "10",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.HTTP_REQUEST,
                        apiKey = "alarm_hook",
                        value = mapOf("deviceId" to "d 1", "trace" to "t1", "active" to true),
                    ),
                )
            }
            assertEquals(200, (result.output as ScadaHttpActionResponse).status)
            assertEquals("POST", captured?.method)
            assertEquals("https://example.test/hook/d+1", captured?.url)
            assertEquals("t1", captured?.headers?.get("X-Trace"))
            assertEquals("{\"active\":true}", captured?.body)

            assertFailsWith<ValidationException> {
                runBlocking {
                    services.actions(http).execute(
                        "10",
                        ScadaRuntimeActionInput(
                            ScadaRuntimeActionType.HTTP_REQUEST,
                            apiKey = "alarm_hook",
                            value = mapOf("active" to true),
                        ),
                    )
                }
            }
        }
    }

    @Test
    fun `接口资产把当前调用者令牌交给宿主网关，不在资产里保存凭据`(@TempDir directory: Path) {
        fixture(directory) { services ->
            services.store.saveResource(
                "10",
                ScadaResourceSave(
                    expectedRevision = "0",
                    code = "device_latest",
                    name = "设备最新采集",
                    kind = "API",
                    content = mapOf(
                        "method" to "GET",
                        "url" to "https://iot-platform.example/admin-api/iot/device/assembly/latest?id={{id}}",
                    ),
                ),
            )
            services.context.accessToken = "caller-token"
            var captured: ScadaHttpRequest? = null
            val http = object : ScadaHttpActionGateway {
                override suspend fun send(request: ScadaHttpRequest): ScadaHttpActionResponse {
                    captured = request
                    return ScadaHttpActionResponse(200, "[]")
                }
            }
            runBlocking {
                services.actions(http).execute(
                    "10",
                    ScadaRuntimeActionInput(
                        ScadaRuntimeActionType.HTTP_REQUEST,
                        apiKey = "device_latest",
                        value = mapOf("id" to "99"),
                    ),
                )
            }
            assertEquals("GET", captured?.method)
            assertEquals("https://iot-platform.example/admin-api/iot/device/assembly/latest?id=99", captured?.url)
            // 资产头里没有 Authorization：令牌由业务层从当前调用上下文带上，网关再决定是否下发。
            assertEquals(null, captured?.headers?.get("Authorization"))
            assertEquals("caller-token", captured?.callerToken)
        }
    }

    private fun fixture(
        directory: Path,
        client: DeviceClient = AssemblyTestClient(),
        test: (ActionServices) -> Unit,
    ) {
        val config = DatabaseConfig(
            "jdbc:sqlite:${directory.resolve("actions.db")}",
            "",
            "",
            "org.sqlite.JDBC",
            maximumPoolSize = 1,
        )
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute(
                    "INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES " +
                        "(10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'项目乙','PROJECT',CURRENT_TIMESTAMP,3)",
                )
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1)")
                connection.execute(
                    "INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES " +
                        "(99,'本项目设备','DEVICE',10,CURRENT_TIMESTAMP),(88,'其他项目设备','DEVICE',20,CURRENT_TIMESTAMP)",
                )
            }
            val models = ModelDocumentStore(database)
            val reader = AssemblyReader(database, models)
            val store = ScadaAssetStore(database, ProjectAccess(source, context), context)
            val flows = ScadaFlowService(
                store,
                reader,
                DeviceSessionRegistry(client),
                NodeScadaEvaluator(ScadaNodeSettings()),
                TelemetryQueries(database),
            )
            test(ActionServices(context, database, models, reader, client, store, flows))
        }
    }
}

private data class ActionServices(
    val context: ScadaTestContext,
    val database: AssemblyDatabase,
    val models: ModelDocumentStore,
    val reader: AssemblyReader,
    val client: DeviceClient,
    val store: ScadaAssetStore,
    val flows: ScadaFlowService,
) {
    fun actions(http: ScadaHttpActionGateway? = null) =
        ScadaActionService(store, reader, DeviceSessionRegistry(client), flows, http, context)

    fun configureDevice(
        driverId: String = "example",
        protocolCode: String = "example",
        connectionString: String = "example://localhost",
        address: String = "temperature",
        enabled: Boolean = false,
    ) {
        val model = models.publish(
            ModelPublishInput(
                "action-meter",
                """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Action meter","properties":{"temperature":{"type":"number","readOnly":false}}}""",
            ),
        )
        AssemblyWriter(database, models, reader, client, ComponentCatalog(database, models)).save(
            AssemblyOwner(AssemblyKind.DEVICE, "99"),
            AssemblyConfiguration(
                expectedRevision = "0",
                modelId = model.id,
                connections = listOf(
                    ConnectionConfiguration(
                        id = "draft:main",
                        name = "Example",
                        driverId = driverId,
                        protocolCode = protocolCode,
                        connectionString = connectionString,
                    ),
                ),
                properties = listOf(
                    PropertyConfiguration(
                        key = "temperature",
                        connectionId = "draft:main",
                        readAddress = address,
                        writeAddress = address,
                    ),
                ),
                enabled = enabled,
            ),
        )
    }
}
