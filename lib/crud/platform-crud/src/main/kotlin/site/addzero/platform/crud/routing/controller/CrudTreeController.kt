package site.addzero.platform.crud.routing.controller

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.util.getValue
import site.addzero.platform.crud.routing.assist.receiveCrudJson
import site.addzero.platform.crud.routing.assist.receiveCrudTreeMoveCommand
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand

internal fun <E : Any> Route.installCrudTreeController(spec: CrudRouteSpec<E>) {
    if (CrudRouteOperation.TREE !in spec.enabledOperations) {
        return
    }
    get("/tree") {
        val keyword: String? by call.queryParameters
        val response = spec.operations.tree(keyword)
        call.respond(response)
    }
    get("/breadcrumb") {
        val nodeId: Long by call.queryParameters
        val response = spec.operations.breadcrumb(nodeId)
        call.respond(response)
    }
    put("/move") {
        val command = call.receiveCrudTreeMoveCommand(spec.objectMapper)
        val response = spec.operations.move(command)
        call.respond(response)
    }
    put("/change-parent") {
        val command = call.receiveCrudJson(CrudTreeChangeParentCommand::class.java, spec.objectMapper)
        val response = spec.operations.changeParent(command)
        call.respond(response)
    }
}
