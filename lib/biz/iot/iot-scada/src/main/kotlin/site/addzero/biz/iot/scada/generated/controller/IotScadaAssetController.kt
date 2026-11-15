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

/** 元数据 iotScadaAsset 的聚合传输；禁用通用 CRUD，避免绕过修订与租户授权。 */
@Single
class IotScadaAssetController(
    private val store: ScadaAssetStore,
    private val runtime: ScadaRuntimeStore,
    private val preview: ScadaAssetPreview,
    private val flows: ScadaFlowService,
    private val actions: ScadaActionService,
    private val pages: ScadaPageStore,
) : Controller {
    override val routeKey = "/iot/scada-asset"

    override fun Route.installEndpoints() {
        install(AssemblyJson)
        post("/pages") {
            val input = call.receive<ScadaPagePublish>()
            val response = pages.publish(input)
            call.respond(response)
        }
        get("/pages/resolve") {
            // 缺参交给统一校验返回业务 400；直接委托读参会抛 Ktor 500。
            val screen = call.queryParameters["screen"].orEmpty()
            val response = pages.resolve(screen)
            call.respond(response)
        }
        get("/pages/{code}") {
            val code: String by call.parameters
            val response = pages.read(code)
            call.respond(response)
        }
        get("/pages/{code}/history") {
            val code: String by call.parameters
            val response = pages.history(code)
            call.respond(response)
        }
        post("/pages/{code}/rollback") {
            val code: String by call.parameters
            val input = call.receive<ScadaPageRollback>()
            val response = pages.rollback(code, input)
            call.respond(response)
        }
        get("/symbols") {
            val response = store.symbols()
            call.respond(response)
        }
        put("/symbols") {
            val input = call.receive<ScadaResourceSave>()
            val response = store.saveSymbol(input)
            call.respond(response)
        }
        post("/symbols/delete") {
            val input = call.receive<ScadaResourceDelete>()
            val response = store.deleteResource(input, symbolsOnly = true)
            call.respond(response.assets)
        }
        post("/symbols/restore") {
            val input = call.receive<ScadaResourceRestore>()
            val response = store.restoreResource(input, symbolsOnly = true)
            call.respond(response.assets)
        }
        get("/symbols/archived") {
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = store.archived("SYMBOL", pageNo, pageSize)
            call.respond(response)
        }
        get("/symbols/bundle") {
            val response = store.exportBundle(symbolsOnly = true)
            call.respond(response)
        }
        post("/symbols/bundle") {
            val overwrite: Boolean? by call.request.queryParameters
            val input = call.receive<ScadaBundle>()
            val response = store.importBundle(input, overwrite == true, symbolsOnly = true)
            call.respond(response)
        }
        post("/symbols/bundle/preview") {
            val overwrite: Boolean? by call.request.queryParameters
            val input = call.receive<ScadaBundle>()
            val response = store.planBundle(input, overwrite == true, symbolsOnly = true)
            call.respond(response)
        }
        get("/symbols/changes") {
            val assetId: String? by call.request.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = store.changes(assetId, pageNo, pageSize, symbolsOnly = true)
            call.respond(response)
        }
        get("/symbols/changes/{changeId}") {
            val assetId: String by call.queryParameters
            val changeId: String by call.parameters
            val response = store.version(assetId, changeId, symbolsOnly = true)
            call.respond(response)
        }
        get("/apis/{code}") {
            val code: String by call.parameters
            val response = store.apiContent(code)
            call.respond(response)
        }
        post("/default-apis") {
            val response = store.ensureDefaultApis()
            call.respond(response)
        }
        get("/state") {
            val response = store.state()
            call.respond(response)
        }
        put("/drawings") {
            val input = call.receive<ScadaDrawingSave>()
            val response = store.saveDrawings(input)
            call.respond(response)
        }
        put("/resource") {
            val input = call.receive<ScadaResourceSave>()
            val response = store.saveResource(input)
            call.respond(response)
        }
        post("/delete-resource") {
            val input = call.receive<ScadaResourceDelete>()
            val response = store.deleteResource(input)
            call.respond(response)
        }
        get("/archived") {
            val kind: String by call.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = store.archived(kind, pageNo, pageSize)
            call.respond(response)
        }
        post("/restore-resource") {
            val input = call.receive<ScadaResourceRestore>()
            val response = store.restoreResource(input)
            call.respond(response)
        }
        post("/control-preview") {
            val input = call.receive<ScadaControlPreviewInput>()
            val response = preview.control(input)
            call.respond(response)
        }
        post("/preview") {
            val input = call.receive<ScadaPreviewInput>()
            val response = preview.evaluate(input)
            call.respond(response)
        }
        get("/bundle") {
            val response = store.exportBundle()
            call.respond(response)
        }
        post("/bundle") {
            val overwrite: Boolean? by call.request.queryParameters
            val bundle = call.receive<ScadaBundle>()
            val response = store.importBundle(bundle, overwrite == true)
            call.respond(response)
        }
        post("/bundle/preview") {
            val overwrite: Boolean? by call.request.queryParameters
            val bundle = call.receive<ScadaBundle>()
            val response = store.planBundle(bundle, overwrite == true)
            call.respond(response)
        }
        post("/variable-table") {
            val input = call.receive<ScadaTableInput>()
            val response = store.variableTable(input)
            call.respond(response)
        }
        put("/variable-table") {
            val input = call.receive<ScadaTableSave>()
            val response = store.saveVariableTable(input)
            call.respond(response)
        }
        get("/variable-table") {
            val response = store.exportVariableTable()
            call.respond(response)
        }
        post("/function-table") {
            val input = call.receive<ScadaTableInput>()
            val response = store.functionTable(input)
            call.respond(response)
        }
        put("/function-table") {
            val input = call.receive<ScadaTableSave>()
            val response = store.saveFunctionTable(input)
            call.respond(response)
        }
        get("/function-table") {
            val response = store.exportFunctionTable()
            call.respond(response)
        }
        get("/changes") {
            val assetId: String? by call.request.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = store.changes(assetId, pageNo, pageSize)
            call.respond(response)
        }
        get("/changes/{changeId}") {
            val assetId: String by call.queryParameters
            val changeId: String by call.parameters
            val response = store.version(assetId, changeId)
            call.respond(response)
        }
        get("/runtime") {
            val response = runtime.view()
            call.respond(response)
        }
        put("/runtime") {
            val input = call.receive<ScadaRuntimeConfiguration>()
            val response = runtime.configure(input)
            call.respond(response)
        }
        get("/history") {
            val assetId: String by call.queryParameters
            val from: Long by call.queryParameters
            val to: Long by call.queryParameters
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = runtime.history(assetId, from, to, pageNo, pageSize)
            call.respond(response)
        }
        get("/flows") {
            val response = store.flows()
            call.respond(response)
        }
        get("/flows/{code}") {
            val code: String by call.parameters
            val response = store.flow(code)
            call.respond(response)
        }
        post("/flows/{code}/run") {
            val code: String by call.parameters
            val input = call.receive<ScadaFlowRunInput>()
            val response = flows.run(code, input.input)
            call.respond(response)
        }
        post("/actions") {
            val input = call.receive<ScadaRuntimeActionInput>()
            val response = actions.execute(input)
            call.respond(response)
        }
    }
}
