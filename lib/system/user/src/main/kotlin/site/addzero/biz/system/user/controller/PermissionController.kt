package site.addzero.biz.system.user.controller

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.dto.RoleDataScopeAssignCommand
import site.addzero.biz.system.user.generated.dto.RoleMenuAssignCommand
import site.addzero.biz.system.user.generated.dto.UserRoleAssignCommand
import site.addzero.biz.system.user.generated.service.PermissionService
import site.addzero.platform.web.Controller

@Single
class PermissionController(
    private val service: PermissionService,
) : Controller {
    override val routeKey: String = "/system/permission"

    override fun install(route: Route) {
        route.installPermissionEndpoints(service)
    }
}

internal fun Route.installPermissionEndpoints(service: PermissionService) {
    route("/system/permission") {
        get("/list-role-menus") {
            val roleId: Long by call.queryParameters
            val response = service.findRoleMenuIds(roleId)
            call.respond(response)
        }
        post("/assign-role-menu") {
            val command = call.receive<RoleMenuAssignCommand>()
            val response = service.assignRoleMenus(command)
            call.respond(response)
        }
        post("/assign-role-data-scope") {
            val command = call.receive<RoleDataScopeAssignCommand>()
            val response = service.assignRoleDataScope(command)
            call.respond(response)
        }
        get("/list-user-roles") {
            val userId: Long by call.queryParameters
            val response = service.findUserRoleIds(userId)
            call.respond(response)
        }
        post("/assign-user-role") {
            val command = call.receive<UserRoleAssignCommand>()
            val response = service.assignUserRoles(command)
            call.respond(response)
        }
    }
}
