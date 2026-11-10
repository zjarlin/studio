package site.addzero.biz.iot.assembly.generated.controller

import io.ktor.server.application.call
import io.ktor.server.util.getValue
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.*
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.iot.device.DeviceClient
import site.addzero.biz.iot.project.ProjectAccess
import java.time.Instant

/** Shared transport installed underneath each existing aggregate Controller. */
@Single
class IotAssemblyController(
    private val reader: AssemblyReader,
    private val writer: AssemblyWriter,
    private val models: ModelDocumentStore,
    private val client: DeviceClient,
    private val queries: TelemetryQueries,
    private val operations: DeviceOperations,
    private val records: OperationStore,
    private val descriptions: IotThingDescriptionController,
    private val projectAccess: ProjectAccess,
    private val projectMover: AssetProjectMover,
    private val effectiveModels: EffectiveModelService,
) {
    fun install(parent: Route, kind: AssemblyKind) {
        parent.install(ProjectAssetScope) {
            validate = { call ->
                val projectId = call.request.headers["project-id"]
                if (projectId != null) {
                    projectAccess.requireAccess(projectId)
                    val requestedProject = call.request.queryParameters["projectId"]
                    if (requestedProject != null && requestedProject != projectId) {
                        throw site.addzero.platform.core.AuthorizationException("查询项目与当前项目不一致")
                    }
                    val assetId = call.request.queryParameters["id"] ?: call.request.queryParameters["deviceId"]
                    if (assetId != null) {
                        reader.requireProject(AssemblyOwner(kind, assetId), projectId)
                    }
                }
            }
        }
        // 变更所属项目：唯一入口挂在资产路由上，产品与设备各一份实现。
        parent.post("/change-project") {
            val input = call.receive<AssetProjectChangeInput>()
            call.respond(projectMover.move(kind, input))
        }
        parent.route("/assembly") {
            install(AssemblyJson)
            descriptions.install(this, kind)
            get("/connections") {
                val response = reader.connections()
                call.respond(response)
            }
            get {
                val owner = call.assemblyOwner(kind)
                val response = reader.get(owner)
                call.respond(response)
            }
            put {
                val owner = call.assemblyOwner(kind)
                val input = call.receive<AssemblyConfiguration>()
                val response = writer.save(owner, input)
                call.respond(response)
            }
            get("/capabilities") {
                val response = mapOf("drivers" to client.protocols())
                call.respond(response)
            }
            // 产品/设备的有效物模型：本体字段 + 各组件实例字段（带 `组件键.实例键.` 前缀）。
            // 产品本身不再保存第二份字段，物模型直接由成套清单的组件并集返回。
            get("/effective-model") {
                val owner = call.assemblyOwner(kind)
                call.respond(mapOf("document" to effectiveModels.document(owner)))
            }
            get("/models") {
                // 模型库是租户级共享库：选择器按关键词远程检索，避免把全部版本塞进下拉。
                // 默认参数保持原行为（全部版本、最多 1000 条），旧调用方无需改动。
                val keyword: String? by call.queryParameters
                val latestOnly: String? by call.queryParameters
                val limit: Int? by call.queryParameters
                val response = models.list(keyword, latestOnly.toFlag(), limit ?: 1000)
                call.respond(response)
            }
            post("/models") {
                val input = call.receive<ModelPublishInput>()
                val response = models.publish(input)
                call.respond(response)
            }
            delete("/models/{modelId}") {
                val modelId = requireNotNull(call.parameters["modelId"])
                models.delete(modelId)
                val response = mapOf("deleted" to true)
                call.respond(response)
            }
            post("/stop") {
                val owner = call.assemblyOwner(kind)
                val response = writer.stop(owner)
                call.respond(response)
            }
            post("/apply-product") {
                val owner = call.assemblyOwner(kind)
                val input = call.receive<ProductAssemblyInput>()
                val response = writer.applyProduct(owner, input)
                call.respond(response)
            }
            post("/read") {
                val owner = call.assemblyOwner(kind)
                val component: String? by call.queryParameters
                val slot = component
                // component 为空或缺省表示整个装配；显式传 core/空串表示只试读本体点位。
                val keys = when {
                    slot == null -> null
                    slot.isBlank() || slot == "core" -> {
                        val view = reader.get(owner)
                        val prefixes = view.configuration.components.map { "${it.key}.${it.instanceKey}." }
                        val points = view.configuration.properties.filter {
                            it.readAddress != null && prefixes.none { prefix -> it.key.startsWith(prefix) }
                        }
                        require(points.isNotEmpty()) { "本体尚未配置可读点位" }
                        points.map { it.key }.toSet()
                    }
                    else -> {
                        val view = reader.get(owner)
                        require(view.configuration.components.any { "${it.key}.${it.instanceKey}" == slot }) { "组件不属于当前设备" }
                        val points = view.configuration.properties.filter { it.key.startsWith("$slot.") && it.readAddress != null }
                        require(points.isNotEmpty()) { "组件尚未配置可读点位" }
                        points.map { it.key }.toSet()
                    }
                }
                val response = operations.preview(owner, keys)
                call.respond(response)
            }
            get("/latest") {
                val owner = call.assemblyOwner(kind)
                val response = queries.latest(owner)
                call.respond(response)
            }
            get("/status") {
                val owner = call.assemblyOwner(kind)
                val response = queries.status(owner)
                call.respond(response)
            }
            get("/history") {
                val owner = call.assemblyOwner(kind)
                val from: String? by call.queryParameters
                val to: String? by call.queryParameters
                val limit: Int? by call.queryParameters
                val propertyId: String? by call.queryParameters
                val end = to?.let(Instant::parse) ?: Instant.now()
                val start = from?.let(Instant::parse) ?: end.minusSeconds(3600)
                val response = queries.history(owner, start, end, propertyId, limit ?: 200)
                call.respond(response)
            }
            get("/history-page") {
                val owner = call.assemblyOwner(kind)
                val from: String? by call.queryParameters
                val to: String? by call.queryParameters
                val pageNo: Int? by call.queryParameters
                val pageSize: Int? by call.queryParameters
                // 点位筛选（identifier），供历史面板按属性过滤；缺省表示不筛选。
                val propertyKey: String? by call.queryParameters
                val end = to?.let(Instant::parse) ?: Instant.now()
                val start = from?.let(Instant::parse) ?: end.minusSeconds(86400)
                val response = queries.historyPage(owner, start, end, pageNo ?: 1, pageSize ?: 10, propertyKey)
                call.respond(response)
            }
            get("/statistics") {
                val owner = call.assemblyOwner(kind)
                val from: String? by call.queryParameters
                val to: String? by call.queryParameters
                val end = to?.let(Instant::parse) ?: Instant.now()
                val start = from?.let(Instant::parse) ?: end.minusSeconds(86400)
                val response = queries.statistics(owner, start, end)
                call.respond(response)
            }
            get("/statistics/buckets") {
                val owner = call.assemblyOwner(kind)
                val propertyId: String? by call.queryParameters
                val from: String? by call.queryParameters
                val to: String? by call.queryParameters
                val bucketMillis: Long? by call.queryParameters
                val end = to?.let(Instant::parse) ?: Instant.now()
                val start = from?.let(Instant::parse) ?: end.minusSeconds(86400)
                val property = propertyId ?: throw IllegalArgumentException("propertyId 不能为空")
                val response = queries.bucketStatistics(owner, property, start, end, bucketMillis ?: 60_000)
                call.respond(response)
            }
            get("/events") {
                val owner = call.assemblyOwner(kind)
                val after: String? by call.queryParameters
                val response = queries.events(owner, after, 200)
                call.respond(response)
            }
            get("/operations") {
                val owner = call.assemblyOwner(kind)
                val response = records.history(owner)
                call.respond(response)
            }
            mapOf("write" to "WRITE", "invoke" to "INVOKE").forEach { (path, operation) ->
                post("/$path") {
                    val owner = call.assemblyOwner(kind)
                    val input = call.receive<DeviceOperationInput>()
                    val response = operations.execute(owner, operation, input)
                    call.respond(response)
                }
            }
        }
    }
}

internal fun RoutingCall.assemblyOwner(kind: AssemblyKind): AssemblyOwner {
    val id: String by queryParameters
    return AssemblyOwner(kind, id)
}

/** 查询串里的布尔开关：接受 true/1/yes（大小写不敏感），其余视为 false。 */
private fun String?.toFlag(): Boolean = when (this?.trim()?.lowercase()) {
    "true", "1", "yes", "on" -> true
    else -> false
}
