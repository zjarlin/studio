package site.addzero.biz.iot.assembly.generated.controller

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyJson
import site.addzero.biz.iot.assembly.ComponentCatalog
import site.addzero.biz.iot.assembly.ComponentCatalogInput
import site.addzero.biz.iot.assembly.ModelDocumentStore
import site.addzero.biz.iot.assembly.ModelPublishInput
import site.addzero.biz.iot.assembly.nodeId
import site.addzero.iot.device.DeviceClient
import site.addzero.platform.web.Controller

/**
 * 组件库：组件 = 一种协议 + 一个物模型，租户内复用，不绑定现场连接。
 *
 * 创建组件的向导只提交协议与物模型（以及模板点位），键与标题由服务端派生；
 * 产品和设备只在装配里引用组件标识。
 */
@Single
class IotComponentController(
    private val catalog: ComponentCatalog,
    private val client: DeviceClient,
    private val models: ModelDocumentStore,
) : Controller {
    override val routeKey = "/iot/component"

    override fun Route.installEndpoints() {
        install(AssemblyJson)
        get {
            val keyword: String? by call.queryParameters
            val limit: Int? by call.queryParameters
            val response = catalog.list(keyword, limit ?: 500)
            call.respond(response)
        }
        // 协议列表与装配工作台共用同一份驱动能力，避免向导自己再写一份静态协议清单。
        get("/protocols") {
            val response = mapOf("drivers" to client.protocols())
            call.respond(response)
        }
        // 组件库是租户级独立入口：物模型候选也走组件库路由，不依赖某个产品/设备的装配上下文。
        get("/models") {
            val keyword: String? by call.queryParameters
            val latestOnly: String? by call.queryParameters
            val response = models.list(keyword, latestOnly == "true", 1000)
            call.respond(response)
        }
        // 编辑旧组件时按 id 取回固定版本，避免模型库列表分页/搜索找不到它。
        get("/models/{modelId}") {
            val modelId = requireNotNull(call.parameters["modelId"])
            val response = models.get(modelId)
            call.respond(response)
        }
        // 新建组件时就地定义或导入物模型，不必先进入某个产品/设备；发布后的版本进入租户模型库。
        post("/models") {
            val input = call.receive<ModelPublishInput>()
            val response = models.publish(input)
            call.respond(response)
        }
        post {
            val input = call.receive<ComponentCatalogInput>()
            val response = catalog.save(input)
            call.respond(response)
        }
        put {
            val input = call.receive<ComponentCatalogInput>()
            val response = catalog.save(input)
            call.respond(response)
        }
        delete("/{id}") {
            val id = requireNotNull(call.parameters["id"])
            catalog.delete(id)
            val response = mapOf("deleted" to true)
            call.respond(response)
        }
    }
}
