package site.addzero.platform.crud.runtime

import io.ktor.server.request.receiveText
import io.ktor.server.response.respond
import io.ktor.server.routing.*
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode

// 运行期 CRUD 的 HTTP 入口，按 Controller 契约注册，供宿主路由装配。
@Single(binds = [Controller::class])
class RuntimeCrudController(private val crud: JdbcRuntimeCrud, private val contextProvider: CallContextProvider, private val mapper: ObjectMapper) : Controller {
    override val routeKey = "/runtime-crud"
    override fun Route.installEndpoints() {
        get("/resources") {
            val result = crud.resources(contextProvider.current)
            call.respond(result)
        }
        get("/{code}/metadata") {
            val code = call.parameters["code"] ?: throw ValidationException("缺少资源编码")
            val result = crud.metadata(code, contextProvider.current)
            call.respond(result)
        }
        get("/{code}/page") {
            val code = call.parameters["code"] ?: throw ValidationException("缺少资源编码")
            val query = call.request.queryParameters.entries().associate { it.key to it.value.single() }
            val result = crud.page(code, contextProvider.current, query)
            call.respond(result)
        }
        post("/{code}/create") {
            val code = call.parameters["code"] ?: throw ValidationException("缺少资源编码")
            val body = call.receiveText()
            val input = parse(body)
            val result = crud.create(code, contextProvider.current, input)
            call.respond(result)
        }
        put("/{code}/update") {
            val code = call.parameters["code"] ?: throw ValidationException("缺少资源编码")
            val body = call.receiveText()
            val input = parse(body)
            val result = crud.update(code, contextProvider.current, input)
            call.respond(result)
        }
        delete("/{code}/delete") {
            val code = call.parameters["code"] ?: throw ValidationException("缺少资源编码")
            val id: String? by call.queryParameters
            val primaryKey = id?.takeIf(String::isNotBlank) ?: throw ValidationException("缺少主键")
            val result = crud.delete(code, contextProvider.current, primaryKey)
            call.respond(result)
        }
    }
    private fun parse(body: String): ObjectNode {
        val node = try { mapper.readTree(body) } catch (_: tools.jackson.core.JacksonException) { throw ValidationException("JSON 格式非法") }
        return node as? ObjectNode ?: throw ValidationException("请求必须是 JSON 对象")
    }
}
