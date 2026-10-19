package site.addzero.biz.iot.scada.generated.controller

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyJson
import site.addzero.biz.iot.scada.*
import site.addzero.platform.web.Controller

/** 元数据 iotScadaAsset 的聚合传输；禁用通用 CRUD，避免绕过修订与项目授权。 */
@Single
class IotScadaAssetController(
    private val store: ScadaAssetStore,
    private val runtime: ScadaRuntimeStore,
    private val preview: ScadaAssetPreview,
    private val imports: ScadaAssetImport,
    private val flows: ScadaFlowService,
    private val actions: ScadaActionService,
) : Controller {
    override val routeKey = "/iot/scada-asset"

    override fun Route.installEndpoints() {
        install(AssemblyJson)
        get("/state") {
            val projectId: String by call.queryParameters
            val response = store.state(projectId)
            call.respond(response)
        }
        put("/drawings") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaDrawingSave>()
            val response = store.saveDrawings(projectId, input)
            call.respond(response)
        }
        put("/resource") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaResourceSave>()
            val response = store.saveResource(projectId, input)
            call.respond(response)
        }
        post("/delete-resource") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaResourceDelete>()
            val response = store.deleteResource(projectId, input)
            call.respond(response)
        }
        get("/archived") {
            val projectId: String by call.queryParameters
            val kind: String by call.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = store.archived(projectId, kind, pageNo, pageSize)
            call.respond(response)
        }
        post("/restore-resource") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaResourceRestore>()
            val response = store.restoreResource(projectId, input)
            call.respond(response)
        }
        post("/control-preview") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaControlPreviewInput>()
            val response = preview.control(projectId, input)
            call.respond(response)
        }
        post("/preview") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaPreviewInput>()
            val response = preview.evaluate(projectId, input)
            call.respond(response)
        }
        post("/import-preview") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaImportInput>()
            val response = imports.preview(projectId, input)
            call.respond(response)
        }
        post("/import") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaImportInput>()
            val response = imports.apply(projectId, input)
            call.respond(response)
        }
        get("/bundle") {
            val projectId: String by call.queryParameters
            call.respond(store.exportBundle(projectId))
        }
        post("/bundle") {
            val projectId: String by call.queryParameters
            val overwrite: Boolean? by call.request.queryParameters
            val bundle = call.receive<ScadaBundle>()
            call.respond(store.importBundle(projectId, bundle, overwrite == true))
        }
        post("/bundle/preview") {
            val projectId: String by call.queryParameters
            val overwrite: Boolean? by call.request.queryParameters
            val bundle = call.receive<ScadaBundle>()
            call.respond(store.planBundle(projectId, bundle, overwrite == true))
        }
        post("/variable-table") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaTableInput>()
            call.respond(store.variableTable(projectId, input))
        }
        put("/variable-table") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaTableSave>()
            call.respond(store.saveVariableTable(projectId, input))
        }
        get("/variable-table") {
            val projectId: String by call.queryParameters
            call.respond(store.exportVariableTable(projectId))
        }
        post("/function-table") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaTableInput>()
            call.respond(store.functionTable(projectId, input))
        }
        put("/function-table") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaTableSave>()
            call.respond(store.saveFunctionTable(projectId, input))
        }
        get("/function-table") {
            val projectId: String by call.queryParameters
            call.respond(store.exportFunctionTable(projectId))
        }
        get("/changes") {
            val projectId: String by call.queryParameters
            val assetId: String? by call.request.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            call.respond(store.changes(projectId, assetId, pageNo, pageSize))
        }
        get("/changes/{changeId}") {
            val projectId: String by call.queryParameters
            val assetId: String by call.queryParameters
            val changeId: String by call.parameters
            call.respond(store.version(projectId, assetId, changeId))
        }
        get("/runtime") {
            val projectId: String by call.queryParameters
            val response = runtime.view(projectId)
            call.respond(response)
        }
        put("/runtime") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaRuntimeConfiguration>()
            val response = runtime.configure(projectId, input)
            call.respond(response)
        }
        get("/history") {
            val projectId: String by call.queryParameters
            val assetId: String by call.queryParameters
            val from: Long by call.queryParameters
            val to: Long by call.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = runtime.history(projectId, assetId, from, to, pageNo, pageSize)
            call.respond(response)
        }
        get("/flows") {
            val projectId: String by call.queryParameters
            val response = store.flows(projectId)
            call.respond(response)
        }
        get("/flows/{code}") {
            val projectId: String by call.queryParameters
            val code: String by call.parameters
            val response = store.flow(projectId, code)
            call.respond(response)
        }
        post("/flows/{code}/run") {
            val projectId: String by call.queryParameters
            val code: String by call.parameters
            val input = call.receive<ScadaFlowRunInput>()
            val response = flows.run(projectId, code, input.input)
            call.respond(response)
        }
        post("/actions") {
            val projectId: String by call.queryParameters
            val input = call.receive<ScadaRuntimeActionInput>()
            call.respond(actions.execute(projectId, input))
        }
    }
}
