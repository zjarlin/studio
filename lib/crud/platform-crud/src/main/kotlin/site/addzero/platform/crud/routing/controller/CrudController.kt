package site.addzero.platform.crud.routing.controller

import io.ktor.http.content.NullBody
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import site.addzero.platform.crud.routing.assist.crudQueryConditions
import site.addzero.platform.crud.routing.assist.receiveCrudEntity
import site.addzero.platform.crud.routing.assist.receiveOptionalCrudEntity
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.web.allowAnonymous

fun <E : Any> Route.installCrud(spec: CrudRouteSpec<E>) {
    route(spec.path) {
        installCrudOperations(spec)
    }
}

/** 在当前 Route 下安装 CRUD、树和 Excel 能力。 */
fun <E : Any> Route.installCrudOperations(spec: CrudRouteSpec<E>) {
    if (!spec.authenticated) {
        allowAnonymous {
            registerCrudOperations(spec)
        }
        return
    }
    registerCrudOperations(spec)
}

private fun <E : Any> Route.registerCrudOperations(spec: CrudRouteSpec<E>) {
    if (CrudRouteOperation.CREATE in spec.enabledOperations) {
        post("/create") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.create(entity)
            call.respond<Any>(response)
        }
    }
    if (CrudRouteOperation.UPSERT in spec.enabledOperations) {
        post("/upsert") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.upsert(entity)
            call.respond<Any>(response)
        }
    }
    if (CrudRouteOperation.UPDATE in spec.enabledOperations) {
        put("/update") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.update(entity)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.DELETE in spec.enabledOperations) {
        delete("/delete") {
            val id: Long by call.queryParameters
            val response = spec.operations.delete(id)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.DELETE_LIST in spec.enabledOperations) {
        delete("/delete-list") {
            val ids: List<Long> by call.queryParameters
            val response = spec.operations.deleteList(ids)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.GET in spec.enabledOperations) {
        get("/get") {
            val id: Long by call.queryParameters
            val entity = spec.operations.findById(id)
            val response = entity ?: NullBody
            call.respond(response)
        }
    }
    if (CrudRouteOperation.PAGE in spec.enabledOperations) {
        get("/page") {
            val pageNo: Int? by call.queryParameters
            val pageSize: Int? by call.queryParameters
            val conditions = call.crudQueryConditions(PAGE_QUERY_PARAMETERS)
            val resolvedPageNo = pageNo ?: 1
            val resolvedPageSize = pageSize ?: 10
            val response = spec.operations.page(resolvedPageNo, resolvedPageSize, conditions)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.SIMPLE_LIST in spec.enabledOperations) {
        SIMPLE_LIST_PATHS.forEach { path ->
            get(path) {
                val conditions = call.crudQueryConditions(PAGE_QUERY_PARAMETERS)
                val response = spec.operations.simpleList(conditions)
                call.respond(response)
            }
        }
    }
    if (CrudRouteOperation.LIST_BY_CONDITION in spec.enabledOperations) {
        post("/list-by-condition") {
            val condition = call.receiveOptionalCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.listByCondition(condition)
            call.respond(response)
        }
    }
    installCrudTreeController(spec)
    installCrudExcelController(spec)
}

private val PAGE_QUERY_PARAMETERS = setOf("pageNo", "pageSize")
private val SIMPLE_LIST_PATHS = listOf(
    "/simple-list",
    "/list",
    "/list-all",
    "/list-by-condition",
    "/list-simple",
    "/list-all-simple",
)
