package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.*
import site.addzero.biz.system.user.generated.service.MenuService
import site.addzero.biz.system.user.generated.service.PermissionService
import site.addzero.biz.system.user.generated.service.RoleService
import site.addzero.biz.system.user.controller.PermissionController
import site.addzero.biz.system.user.generated.controller.SystemMenuController
import site.addzero.biz.system.user.generated.controller.SystemRoleController
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class AccessControlControllerTest {
    @Test
    fun `serves role menu and permission business routes`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val roleService = RecordingRoleService(callContextProvider)
        val menuService = RecordingMenuService()
        val permissionService = RecordingPermissionService(callContextProvider)
        val roleController = SystemRoleController(
            service = TestSystemRoleCrudService(),
            roleService = roleService,
        )
        val menuController = SystemMenuController(
            service = TestSystemMenuCrudService(),
            menuService = menuService,
            catalog = object : site.addzero.biz.system.user.menu.MenuCatalogOperations {
                override suspend fun synchronize(catalog: site.addzero.biz.system.user.menu.MenuCatalog) = catalog.menus.size
                override suspend fun hasDefaults(menuId: Long) = false
                override suspend fun reset(menuId: Long) = false
            },
        )
        val permissionController = PermissionController(permissionService)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/system/role/**",
                    "GET:/system/menu/**",
                    "POST:/system/menu/**",
                    "PUT:/system/menu/**",
                    "GET:/system/permission/**",
                    "POST:/system/permission/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    roleController.install(this)
                    menuController.install(this)
                    permissionController.install(this)
                }
            }
        }

        val rolePage = client.get("/system/role/page?pageNo=2&pageSize=5&name=管理员&status=1") {
            bearerAuth(token)
        }
        val menuList = client.get("/system/menu/list?name=系统&status=1") {
            bearerAuth(token)
        }
        val roleMenus = client.get("/system/permission/list-role-menus?roleId=3") {
            bearerAuth(token)
        }
        val assignUserRole = client.post("/system/permission/assign-user-role") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"userId":7,"roleIds":[3,4]}""")
        }
        val manifest = """{"schemaVersion":1,"application":"fixture","packages":[],"menus":[]}"""
        // change-parent 仍保留（拖拽/外部入口用）：nodeId 必填，parentId 为 null 表示移到顶级。
        val changeParent = client.put("/system/menu/change-parent") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"nodeId":12,"parentId":null}""")
        }
        val rejected = client.post("/system/menu/metadata/sync") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(manifest)
        }
        val administrator = tokenService.issue(LoginPrincipal(
            userId = 1, userType = 1, tenantId = 9,
            permissions = setOf("POST:/system/menu/**"), roles = setOf("super_admin"),
        )).accessToken
        val synchronized = client.post("/system/menu/metadata/sync") {
            bearerAuth(administrator)
            contentType(ContentType.Application.Json)
            setBody(manifest)
        }
        val mapper = jacksonObjectMapper()
        assertEquals(403, mapper.readTree(rejected.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(synchronized.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(synchronized.body<String>())["data"].asInt())


        assertEquals(0, mapper.readTree(rolePage.body<String>())["code"].asInt())
        assertEquals(2, roleService.query?.pageNo)
        assertEquals("管理员", roleService.query?.name)
        assertEquals(9L, roleService.context?.visitTenantId)
        assertEquals("系统", menuService.query?.name)
        assertEquals(3L, permissionService.roleId)
        assertEquals(9L, permissionService.context?.visitTenantId)
        assertEquals(setOf(3L, 4L), permissionService.userRoleCommand?.roleIds)
        assertEquals(true, mapper.readTree(assignUserRole.body<String>())["data"].asBoolean())
        assertEquals(0, mapper.readTree(changeParent.body<String>())["code"].asInt())
        assertEquals(12L, menuService.parentCommand?.nodeId)
        assertEquals(null, menuService.parentCommand?.parentId)
        assertEquals(0, mapper.readTree(menuList.body<String>())["code"].asInt())
        assertEquals(2, mapper.readTree(roleMenus.body<String>())["data"].size())
    }
}

private class RecordingRoleService(
    private val callContextProvider: RequestCallContextProvider,
) : RoleService {
    var query: RolePageQuery? = null
    var context: CallContext? = null

    override suspend fun create(role: SystemRole): SystemRole = role

    override suspend fun upsert(role: SystemRole): SystemRole = role

    override suspend fun update(role: SystemRole): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findPage(query: RolePageQuery): PageResult<SystemRole> {
        this.query = query
        this.context = callContextProvider.current
        return PageResult(emptyList(), 0)
    }
}

private class RecordingMenuService : MenuService {
    var query: MenuQuery? = null
    var parentCommand: MenuChangeParentCommand? = null

    override suspend fun findList(query: MenuQuery): List<SystemMenu> {
        this.query = query
        return emptyList()
    }

    override suspend fun findSimpleList(): List<SystemMenu> = emptyList()

    override suspend fun findTree(keyword: String?): List<SystemMenu> = emptyList()

    override suspend fun findBreadcrumb(nodeId: Long): List<SystemMenu> = emptyList()

    override suspend fun changeParent(command: MenuChangeParentCommand): Boolean {
        parentCommand = command
        return true
    }

    override suspend fun move(command: MenuMoveCommand): Boolean = true
}

private class RecordingPermissionService(
    private val callContextProvider: RequestCallContextProvider,
) : PermissionService {
    var roleId: Long? = null
    var userRoleCommand: UserRoleAssignCommand? = null
    var context: CallContext? = null

    override suspend fun findRoleMenuIds(roleId: Long): Set<Long> {
        this.roleId = roleId
        this.context = callContextProvider.current
        return setOf(1, 2)
    }

    override suspend fun assignRoleMenus(command: RoleMenuAssignCommand): Boolean = true

    override suspend fun assignRoleDataScope(command: RoleDataScopeAssignCommand): Boolean = true

    override suspend fun findUserRoleIds(userId: Long): Set<Long> = emptySet()

    override suspend fun assignUserRoles(command: UserRoleAssignCommand): Boolean {
        userRoleCommand = command
        return true
    }
}
