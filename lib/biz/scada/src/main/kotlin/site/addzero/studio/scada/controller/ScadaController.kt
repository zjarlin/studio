package site.addzero.studio.scada.controller

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.request.receiveText
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import io.ktor.websocket.send
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.SerializationException
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import site.addzero.platform.web.Controller
import site.addzero.studio.contract.CommonResult
import site.addzero.studio.scada.contract.ScadaFlowPageView
import site.addzero.studio.scada.contract.ScadaProjectPageView
import site.addzero.studio.scada.contract.ScadaRunFlowCommand
import site.addzero.studio.scada.contract.ScadaScreenPageView
import site.addzero.studio.scada.contract.ScadaVariableWriteCommand
import site.addzero.studio.scada.internal.ScadaJson
import site.addzero.studio.scada.internal.ScadaRequestException
import site.addzero.studio.scada.internal.ScadaRuntime
import site.addzero.studio.scada.internal.ScadaStore
import site.addzero.studio.scada.internal.scadaBadRequest
import javax.sql.DataSource

class ScadaController(
    dataSource: DataSource,
    schema: String,
    private val runtime: ScadaRuntime,
) : Controller {
    override val routeKey = "/scada"

    private val store = ScadaStore(dataSource, schema)

    override fun install(route: Route) {
        route.installProjectEndpoints()
        route.installScreenEndpoints()
        route.installFlowEndpoints()
        route.installVariableEndpoints()
        route.installRunLogEndpoints()
        route.webSocket("/ws") {
            val projectKey = call.request.queryParameters["projectKey"]
                ?.takeIf(String::isNotBlank)
                ?: scadaBadRequest("projectKey 不能为空")
            send(Frame.Text("""{"type":"ready","projectKey":"$projectKey"}"""))
            val relay = launch {
                runtime.messages.collect { message ->
                    if (message.projectKey != projectKey) return@collect
                    send(Frame.Text(ScadaJson.json.encodeToString(message)))
                }
            }
            try {
                for (frame in incoming) {
                    if (frame !is Frame.Text) continue
                    val payload = runCatching {
                        ScadaJson.json.parseToJsonElement(frame.readText()).jsonObject
                    }.getOrNull() ?: continue
                    val variableKey = payload["variableKey"]?.jsonPrimitive?.contentOrNull ?: continue
                    val value = payload["value"]
                    val quality = payload["quality"]?.jsonPrimitive?.contentOrNull ?: "GOOD"
                    val view = store.writeVariable(projectKey, variableKey, value, quality)
                    runtime.publishVariable(projectKey, variableKey, view.value, view.quality)
                }
            } finally {
                relay.cancel()
            }
        }
    }

    private fun Route.installProjectEndpoints() {
        route("/projects") {
            get {
                val response = runScadaRequest {
                    val pageNo = call.queryInt("pageNo", 1)
                    val pageSize = call.queryInt("pageSize", 20)
                    val page = store.projectPage(pageNo, pageSize)
                    ScadaProjectPageView(
                        rows = page.rows.map { project ->
                            site.addzero.studio.scada.contract.ScadaProjectListItemView(
                                projectKey = project.projectKey,
                                revision = project.revision,
                                name = project.name,
                                description = project.description,
                                updatedAt = project.updatedAt,
                            )
                        },
                        totalRowCount = page.totalRowCount,
                        totalPageCount = page.totalPageCount,
                    )
                }
                call.sendScadaResponse(response)
            }
            post {
                val response = runScadaRequest {
                    val command = ScadaJson.decodeProjectCreate(call.receiveText())
                    store.createProject(
                        projectKey = requireKey(command.projectKey, "projectKey"),
                        name = command.name.requireText("name"),
                        description = command.description,
                        settings = command.settings,
                    )
                }
                call.sendScadaResponse(response)
            }
            route("/{projectKey}") {
                get {
                    val response = runScadaRequest { store.project(call.projectKey()) }
                    call.sendScadaResponse(response)
                }
                put {
                    val response = runScadaRequest {
                        val projectKey = call.projectKey()
                        val command = ScadaJson.decodeProjectUpdate(call.receiveText())
                        store.updateProject(
                            projectKey = projectKey,
                            expectedRevision = command.expectedRevision,
                            name = command.name.requireText("name"),
                            description = command.description,
                            settings = command.settings,
                        )
                    }
                    call.sendScadaResponse(response)
                }
                delete {
                    val response = runScadaRequest {
                        val projectKey = call.projectKey()
                        store.deleteProject(projectKey)
                        true
                    }
                    call.sendScadaResponse(response)
                }
            }
        }
    }

    private fun Route.installScreenEndpoints() {
        route("/screens") {
            get {
                val response = runScadaRequest {
                    val page = store.screenPage(
                        projectKey = call.request.queryParameters["projectKey"],
                        pageNo = call.queryInt("pageNo", 1),
                        pageSize = call.queryInt("pageSize", 20),
                    )
                    ScadaScreenPageView(
                        rows = page.rows.map { screen ->
                            site.addzero.studio.scada.contract.ScadaScreenListItemView(
                                screenKey = screen.screenKey,
                                projectKey = screen.projectKey,
                                revision = screen.revision,
                                name = screen.name,
                                width = screen.width,
                                height = screen.height,
                                updatedAt = screen.updatedAt,
                            )
                        },
                        totalRowCount = page.totalRowCount,
                        totalPageCount = page.totalPageCount,
                    )
                }
                call.sendScadaResponse(response)
            }
            route("/{screenKey}") {
                get {
                    val response = runScadaRequest { store.screen(call.screenKey()) }
                    call.sendScadaResponse(response)
                }
                put {
                    val response = runScadaRequest {
                        val screenKey = call.screenKey()
                        val command = ScadaJson.decodeScreenSave(call.receiveText())
                        val expectedRevision = command.expectedRevision
                        if (expectedRevision == null) {
                            store.createScreen(
                                screenKey = screenKey,
                                projectKey = call.request.queryParameters["projectKey"].requireQuery("projectKey"),
                                name = command.name.requireText("name"),
                                width = command.width,
                                height = command.height,
                                background = command.background,
                                document = ScadaJson.encodeScreen(command.document),
                            )
                        } else {
                            store.updateScreen(
                                screenKey = screenKey,
                                expectedRevision = expectedRevision,
                                name = command.name.requireText("name"),
                                width = command.width,
                                height = command.height,
                                background = command.background,
                                document = ScadaJson.encodeScreen(command.document),
                            )
                        }
                    }
                    call.sendScadaResponse(response)
                }
                delete {
                    val response = runScadaRequest {
                        store.deleteScreen(call.screenKey())
                        true
                    }
                    call.sendScadaResponse(response)
                }
            }
        }
    }

    private fun Route.installFlowEndpoints() {
        route("/flows") {
            get {
                val response = runScadaRequest {
                    val page = store.flowPage(
                        projectKey = call.request.queryParameters["projectKey"],
                        pageNo = call.queryInt("pageNo", 1),
                        pageSize = call.queryInt("pageSize", 20),
                    )
                    ScadaFlowPageView(
                        rows = page.rows.map { flow ->
                            site.addzero.studio.scada.contract.ScadaFlowListItemView(
                                flowKey = flow.flowKey,
                                projectKey = flow.projectKey,
                                revision = flow.revision,
                                name = flow.name,
                                enabled = flow.enabled,
                                nodeCount = flow.document.nodes.size,
                                updatedAt = flow.updatedAt,
                            )
                        },
                        totalRowCount = page.totalRowCount,
                        totalPageCount = page.totalPageCount,
                    )
                }
                call.sendScadaResponse(response)
            }
            route("/{flowKey}") {
                get {
                    val response = runScadaRequest { store.flow(call.flowKey()) }
                    call.sendScadaResponse(response)
                }
                put {
                    val response = runScadaRequest {
                        val flowKey = call.flowKey()
                        val command = ScadaJson.decodeFlowSave(call.receiveText())
                        val expectedRevision = command.expectedRevision
                        if (expectedRevision == null) {
                            store.createFlow(
                                flowKey = flowKey,
                                projectKey = call.request.queryParameters["projectKey"].requireQuery("projectKey"),
                                name = command.name.requireText("name"),
                                enabled = command.enabled,
                                document = ScadaJson.encodeFlow(command.document),
                            )
                        } else {
                            store.updateFlow(
                                flowKey = flowKey,
                                expectedRevision = expectedRevision,
                                name = command.name.requireText("name"),
                                enabled = command.enabled,
                                document = ScadaJson.encodeFlow(command.document),
                            )
                        }
                    }
                    call.sendScadaResponse(response)
                }
                delete {
                    val response = runScadaRequest {
                        store.deleteFlow(call.flowKey())
                        true
                    }
                    call.sendScadaResponse(response)
                }
                post("/run") {
                    val response = runScadaRequest {
                        val flowKey = call.flowKey()
                        val command = runCatching { ScadaJson.json.decodeFromString<ScadaRunFlowCommand>(call.receiveText()) }
                            .getOrElse { ScadaRunFlowCommand() }
                        val flow = store.flow(flowKey)
                        val result = runtime.execute(
                            projectKey = flow.projectKey,
                            flowKey = flow.flowKey,
                            document = flow.document,
                            input = command.input,
                            onLog = { log ->
                                store.appendRunLog(
                                    projectKey = flow.projectKey,
                                    flowKey = flow.flowKey,
                                    nodeId = log.nodeId,
                                    level = log.level,
                                    message = log.message,
                                    payload = null,
                                )
                            },
                            onVariable = { variableKey, value ->
                                store.writeVariable(flow.projectKey, variableKey, value, "GOOD")
                            },
                        )
                        result
                    }
                    call.sendScadaResponse(response)
                }
            }
        }
    }

    private fun Route.installVariableEndpoints() {
        route("/projects/{projectKey}/variables") {
            get {
                val response = runScadaRequest { store.variables(call.projectKey()) }
                call.sendScadaResponse(response)
            }
            put("/{variableKey}") {
                val response = runScadaRequest {
                    val projectKey = call.projectKey()
                    val variableKey = call.parameters["variableKey"].requireQuery("variableKey")
                    val command = runCatching {
                        ScadaJson.json.decodeFromString<ScadaVariableWriteCommand>(call.receiveText())
                    }.getOrElse { ScadaVariableWriteCommand() }
                    val view = store.writeVariable(projectKey, variableKey, command.value, command.quality)
                    runtime.publishVariable(projectKey, variableKey, view.value, view.quality)
                    view
                }
                call.sendScadaResponse(response)
            }
        }
    }

    private fun Route.installRunLogEndpoints() {
        get("/projects/{projectKey}/logs") {
            val response = runScadaRequest {
                store.runLogs(call.projectKey(), call.queryInt("limit", 100))
            }
            call.sendScadaResponse(response)
        }
    }
}

private data class ScadaHttpResponse(
    val status: HttpStatusCode,
    val body: CommonResult<Any?>,
    val cause: Throwable? = null,
)

private suspend fun runScadaRequest(action: suspend () -> Any?): ScadaHttpResponse = try {
    ScadaHttpResponse(HttpStatusCode.OK, CommonResult(0, "", action()))
} catch (cause: CancellationException) {
    throw cause
} catch (cause: ScadaRequestException) {
    ScadaHttpResponse(cause.status, CommonResult(cause.status.value, cause.message, null))
} catch (cause: SerializationException) {
    val status = HttpStatusCode.BadRequest
    ScadaHttpResponse(status, CommonResult(status.value, cause.message ?: "SCADA 请求 JSON 不合法", null))
} catch (cause: IllegalArgumentException) {
    val status = HttpStatusCode.BadRequest
    ScadaHttpResponse(status, CommonResult(status.value, cause.message ?: "SCADA 请求不合法", null))
} catch (cause: Throwable) {
    val status = HttpStatusCode.InternalServerError
    ScadaHttpResponse(status, CommonResult(status.value, "SCADA 服务内部错误", null), cause)
}

private suspend fun ApplicationCall.sendScadaResponse(response: ScadaHttpResponse) {
    respond(response.status, response.body)
}

private fun ApplicationCall.projectKey(): String =
    parameters["projectKey"]?.takeIf(String::isNotBlank)?.let { requireKey(it, "projectKey") }
        ?: scadaBadRequest("projectKey 不能为空")

private fun ApplicationCall.screenKey(): String =
    parameters["screenKey"]?.takeIf(String::isNotBlank)?.let { requireKey(it, "screenKey") }
        ?: scadaBadRequest("screenKey 不能为空")

private fun ApplicationCall.flowKey(): String =
    parameters["flowKey"]?.takeIf(String::isNotBlank)?.let { requireKey(it, "flowKey") }
        ?: scadaBadRequest("flowKey 不能为空")

private fun String?.requireQuery(name: String): String =
    this?.takeIf(String::isNotBlank) ?: scadaBadRequest("$name 不能为空")

private fun String.requireText(name: String): String =
    trim().takeIf(String::isNotEmpty) ?: scadaBadRequest("$name 不能为空")

private fun requireKey(value: String, name: String): String {
    val normalized = value.trim()
    if (!SCADA_KEY.matches(normalized)) scadaBadRequest("$name 必须是稳定标识")
    return normalized
}

internal fun ApplicationCall.queryInt(name: String, default: Int): Int {
    val value = request.queryParameters[name] ?: return default
    return value.toIntOrNull() ?: scadaBadRequest("$name 必须是整数")
}

private val SCADA_KEY = Regex("[a-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*")
