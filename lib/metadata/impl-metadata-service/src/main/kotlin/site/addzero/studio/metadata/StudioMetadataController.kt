package site.addzero.studio.metadata

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.application.log
import io.ktor.server.request.receive
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import kotlinx.coroutines.CancellationException
import site.addzero.platform.web.Controller
import site.addzero.studio.contract.ConstantCommand
import site.addzero.studio.contract.ConstantListCommand
import site.addzero.studio.contract.ConventionFileCommand
import site.addzero.studio.contract.ContractCommand
import site.addzero.studio.contract.ContractListCommand
import site.addzero.studio.contract.DictionaryCommand
import site.addzero.studio.contract.DictionaryListCommand
import site.addzero.studio.contract.FunctionDefinitionCommand
import site.addzero.studio.contract.FunctionListCommand
import site.addzero.studio.contract.FrontendGenerationCommand
import site.addzero.studio.contract.StudioApplicationCommand
import site.addzero.studio.contract.DtoCommand
import site.addzero.studio.contract.LibraryCommand
import site.addzero.studio.contract.LibraryFeatureCommand
import site.addzero.studio.contract.ModelCommand
import site.addzero.studio.contract.MetadataEditorGrantCommand
import site.addzero.studio.contract.MetadataEditorGrantView
import site.addzero.studio.contract.ModelPageCommand
import site.addzero.studio.contract.MetadataPatchCommand
import site.addzero.studio.runtime.GenerationTargetProfile
import tools.jackson.databind.JsonNode
import javax.sql.DataSource

/** 为当前应用安装元数据 API；依赖 contributor 可见但始终只读。 */
class StudioMetadataController(
    dataSource: DataSource,
    schema: String,
    editableContributorId: String,
    targetProfile: GenerationTargetProfile,
    private val onModelSaved: () -> Unit = {},
    editableContributorIds: Set<String> = emptySet(),
) : Controller {
    override val routeKey = "/lowcode"

    internal val store = MetadataJdbcStore(
        dataSource,
        schema,
        editableContributorId,
        editableContributorIds,
    )
    private val previews = MetadataPreviewService(store, targetProfile)
    private val frontendGeneration = FrontendGenerationService(store)

    override fun install(route: Route) {
        route.route("/lowcode") {
            installLibraryEndpoints()
            installLibraryFeatureEndpoints()
            installModelEndpoints()
            installDtoEndpoints()
            installContractEndpoints()
            installAgentDisplayTextEndpoints()
            installConventionFileEndpoints()
            installConstantEndpoints()
            installDictionaryEndpoints()
            installFunctionEndpoints()
            installApplicationEndpoints()
            installEditorGrantEndpoints()
        }
    }

    /**
     * 管理员授权入口。授权持久化在元数据库，读方法在每次事务里重新解析，
     * 因此这里的写操作立即可被后续元数据请求观察到。
     */
    private fun Route.installEditorGrantEndpoints() {
        route("/editor-grant") {
            get {
                call.respondMetadata {
                    MetadataEditorGrantView(
                        contributorIds = store.readGrantedEditorIds().sorted(),
                        configuredContributorIds = store.editableContributorIds.sorted(),
                    )
                }
            }
            put {
                val command = call.receive<MetadataEditorGrantCommand>()
                call.respondMetadata { store.replaceGrantedEditorIds(command.contributorIds.toSet()) }
            }
        }
    }

    private fun Route.installLibraryEndpoints() {
        route("/library") {
            get("/page") {
                val pageNumber = call.queryInt("pageNo", 1)
                val pageSize = call.queryInt("pageSize", 20)
                call.respondMetadata { store.read { libraryPage(pageNumber, pageSize) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { libraryDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<LibraryCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateLibrary(node) } }
            }
            post("/add") {
                val command = call.receive<LibraryCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveLibrary(node) } }
            }
            put("/update") {
                val command = call.receive<LibraryCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveLibrary(node) } }
            }
            delete("/delete") {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteLibraries(ids) } }
            }
            get("/preview") {
                val id = call.queryId()
                val featureId = call.optionalQueryId("featureId")
                call.respondMetadata { previews.library(id, featureId) }
            }
        }
    }

    private fun Route.installLibraryFeatureEndpoints() {
        route("/library-feature") {
            get("/page") {
                val libraryId = call.optionalQueryId("libraryId")
                val pageNumber = call.queryInt("pageNo", 1)
                val pageSize = call.queryInt("pageSize", 20)
                call.respondMetadata { store.read { libraryFeaturePage(libraryId, pageNumber, pageSize) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { libraryFeatureDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<LibraryFeatureCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateLibraryFeature(node) } }
            }
            post("/create") {
                val command = call.receive<LibraryFeatureCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveLibraryFeature(node) } }
            }
            put("/update") {
                val command = call.receive<LibraryFeatureCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveLibraryFeature(node) } }
            }
            delete("/delete") {
                val id = call.queryId()
                call.respondMetadata { store.write { deleteLibraryFeature(id) } }
            }
        }
    }

    private fun Route.installModelEndpoints() {
        route("/model") {
            post("/page") {
                val request = call.receive<ModelPageCommand>()
                val node = store.mapper.valueToTree<JsonNode>(request)
                call.respondMetadata { store.read { modelPage(node) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { modelDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<ModelCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateModel(node) } }
            }
            post("/add") {
                val command = call.receive<ModelCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { saveModelAndSync(node) }
            }
            put("/update") {
                val command = call.receive<ModelCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { saveModelAndSync(node) }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteModels(ids) } }
            }
            get("/preview") {
                val id = call.queryId()
                call.respondMetadata { previews.model(id) }
            }
            get("/download") {
                val id = call.queryId()
                val files = previews.model(id).files
                call.respondMetadataArchive("lowcode-model-$id.zip", files)
            }
        }
    }

    private suspend fun saveModelAndSync(node: JsonNode): Any {
        val result = store.write { saveModel(node) }
        onModelSaved()
        return result
    }

    private fun Route.installDtoEndpoints() {
        route("/dto") {
            post("/list") {
                call.respondMetadata { store.read { dtoList() } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { dtoDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<DtoCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateDto(node) } }
            }
            post("/add") {
                val command = call.receive<DtoCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveDto(node) } }
            }
            put("/update") {
                val command = call.receive<DtoCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveDto(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteDtos(ids) } }
            }
            get("/validation-rules") {
                call.respondMetadata { dtoValidationRules() }
            }
            post("/reuse-analysis") {
                val command = call.receive<DtoCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { previews.analyzeDtoReuse(node) }
            }
            get("/preview") {
                val id = call.queryId()
                call.respondMetadata { previews.dto(id) }
            }
            get("/download") {
                val id = call.queryId()
                val files = previews.dto(id).files
                call.respondMetadataArchive("lowcode-dto-$id.zip", files)
            }
        }
    }

    private fun Route.installContractEndpoints() {
        route("/contract") {
            post("/list") {
                val request = call.receive<ContractListCommand>()
                val node = store.mapper.valueToTree<JsonNode>(request)
                call.respondMetadata { store.read { contractList(node) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { contractDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<ContractCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateContract(node) } }
            }
            post("/add") {
                val command = call.receive<ContractCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveContract(node) } }
            }
            put("/update") {
                val command = call.receive<ContractCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveContract(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteContracts(ids) } }
            }
            get("/preview") {
                val id = call.queryId()
                call.respondMetadata { previews.contract(id) }
            }
            get("/download") {
                val id = call.queryId()
                val files = previews.contract(id).files.map { file ->
                    MetadataPreviewFile(file.filePath, file.content)
                }
                call.respondMetadataArchive("lowcode-contract-$id.zip", files)
            }
        }
    }

    private fun Route.installAgentDisplayTextEndpoints() {
        route("/agent/display-text") {
            get("/context") {
                call.respondMetadata { store.read { workspaceDisplayTextContext() } }
            }
            post("/apply") {
                val command = call.receive<MetadataPatchCommand>()
                call.respondMetadata { applyWorkspaceDisplayText(command) }
            }
        }
    }

    private suspend fun applyWorkspaceDisplayText(command: MetadataPatchCommand): Int {
        val result = store.write { this.applyWorkspaceDisplayText(command) }
        if (result.modelChanged) {
            onModelSaved()
        }
        return result.applied
    }

    private fun Route.installConventionFileEndpoints() {
        route("/convention-file") {
            post("/list") {
                call.respondMetadata { store.read { conventionFileList() } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { conventionFileDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<ConventionFileCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateConventionFile(node) } }
            }
            post("/add") {
                val command = call.receive<ConventionFileCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveConventionFile(node) } }
            }
            put("/update") {
                val command = call.receive<ConventionFileCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveConventionFile(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteConventionFiles(ids) } }
            }
        }
    }

    private fun Route.installConstantEndpoints() {
        route("/constant") {
            post("/list") {
                val request = call.receive<ConstantListCommand>()
                val node = store.mapper.valueToTree<JsonNode>(request)
                call.respondMetadata { store.read { constantList(node) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { constantDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<ConstantCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateConstant(node) } }
            }
            post("/save") {
                val command = call.receive<ConstantCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveConstant(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteConstants(ids) } }
            }
        }
    }

    private fun Route.installDictionaryEndpoints() {
        route("/dictionary") {
            post("/list") {
                val request = call.receive<DictionaryListCommand>()
                val node = store.mapper.valueToTree<JsonNode>(request)
                call.respondMetadata { store.read { dictionaryList(node) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { dictionaryDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<DictionaryCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateDictionary(node) } }
            }
            post("/save") {
                val command = call.receive<DictionaryCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveDictionary(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteDictionaries(ids) } }
            }
        }
    }

    private fun Route.installApplicationEndpoints() {
        route("/application") {
            get("/catalog") {
                call.respondMetadata { applicationInfrastructureCatalog() }
            }
            post("/list") {
                call.respondMetadata { store.read { applicationList() } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { applicationDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<StudioApplicationCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateApplication(node) } }
            }
            post("/save") {
                val command = call.receive<StudioApplicationCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveApplication(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteApplications(ids) } }
            }
            get("/preview") {
                val id = call.queryId()
                call.respondMetadata { previews.application(id) }
            }
            get("/download") {
                val id = call.queryId()
                val preview = previews.application(id)
                val files = preview.files.map { file -> MetadataPreviewFile(file.filePath, file.content) }
                val archiveName = "application-${preview.applicationId}.zip"
                call.respondMetadataArchive(archiveName, files)
            }
            post("/generate-frontend") {
                val command = call.receive<FrontendGenerationCommand>()
                call.respondMetadata { frontendGeneration.generate(command) }
            }
        }
    }

    private fun Route.installFunctionEndpoints() {
        route("/function") {
            post("/list") {
                val request = call.receive<FunctionListCommand>()
                val node = store.mapper.valueToTree<JsonNode>(request)
                call.respondMetadata { store.read { functionList(node) } }
            }
            get("/detail") {
                val id = call.queryId()
                call.respondMetadata { store.read { functionDetail(id) } }
            }
            post("/validate") {
                val command = call.receive<FunctionDefinitionCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.read { validateFunction(node) } }
            }
            post("/save") {
                val command = call.receive<FunctionDefinitionCommand>()
                val node = store.mapper.valueToTree<JsonNode>(command)
                call.respondMetadata { store.write { saveFunction(node) } }
            }
            delete {
                val ids = call.receive<List<Long>>()
                call.respondMetadata { store.write { deleteFunctions(ids) } }
            }
        }
    }
}

private suspend fun ApplicationCall.respondMetadata(action: suspend () -> Any?) {
    val response = runMetadataRequest(action)
    response.cause?.let { cause ->
        application.log.error("Studio 元数据请求失败", cause)
    }
    val status = response.status
    val body = response.body
    respond(status, body)
}

private suspend fun ApplicationCall.respondMetadataArchive(
    fileName: String,
    files: List<MetadataPreviewFile>,
) {
    val result = runMetadataRequest { archivePreviewFiles(files) }
    result.cause?.let { cause ->
        application.log.error("Studio 元数据归档失败", cause)
    }
    val archive = result.body.data as? ByteArray
    if (archive == null) {
        val status = result.status
        val body = result.body
        respond(status, body)
        return
    }
    response.header(HttpHeaders.ContentDisposition, "attachment; filename=\"$fileName\"")
    val contentType = ContentType("application", "zip")
    respondBytes(archive, contentType, HttpStatusCode.OK)
}

private suspend fun runMetadataRequest(action: suspend () -> Any?): MetadataHttpResponse = try {
    val data = action()
    MetadataHttpResponse(HttpStatusCode.OK, CommonResult(0, "", data))
} catch (cause: CancellationException) {
    throw cause
} catch (cause: MetadataRequestException) {
    MetadataHttpResponse(cause.status, CommonResult(cause.status.value, cause.message, null))
} catch (cause: IllegalArgumentException) {
    val status = HttpStatusCode.BadRequest
    val message = cause.message ?: "元数据请求不合法"
    MetadataHttpResponse(status, CommonResult(status.value, message, null))
} catch (cause: Throwable) {
    val status = HttpStatusCode.InternalServerError
    val body = CommonResult<Any?>(status.value, "Studio 元数据服务内部错误", null)
    MetadataHttpResponse(status, body, cause)
}

private fun ApplicationCall.queryId(): Long {
    val value = request.queryParameters.getAll("id")?.firstOrNull()
    return value?.toLongOrNull() ?: badRequest("id 必须是整数")
}

private fun ApplicationCall.optionalQueryId(name: String): Long? {
    val value = request.queryParameters.getAll(name)?.firstOrNull() ?: return null
    return value.toLongOrNull() ?: badRequest("$name 必须是整数")
}

private fun ApplicationCall.queryInt(name: String, default: Int): Int {
    val value = request.queryParameters[name] ?: return default
    return value.toIntOrNull() ?: badRequest("$name 必须是整数")
}
