package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.*
import site.addzero.biz.system.user.generated.service.DepartmentService
import site.addzero.biz.system.user.generated.service.UserService
import site.addzero.biz.system.user.generated.controller.SystemDeptController
import site.addzero.biz.system.user.generated.controller.SystemUserController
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

class UserControllerTest {
    @Test
    fun `serves user page profile and department tree routes`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val userService = RecordingUserService(callContextProvider)
        val departmentService = RecordingDepartmentService(callContextProvider)
        val userController = SystemUserController(
            service = TestSystemUserCrudService(),
            userService = userService,
            callContextProvider = callContextProvider,
        )
        val departmentCrudService = TestSystemDeptCrudService()
        val departmentController = SystemDeptController(
            service = departmentCrudService,
            departmentService = departmentService,
        )
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/system/user/**",
                    "POST:/system/user/**",
                    "PUT:/system/user/**",
                    "GET:/system/dept/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    userController.install(this)
                    departmentController.install(this)
                }
            }
        }

        val page = client.get("/system/user/page?pageNo=2&pageSize=5&deptId=4&roleId=3") {
            bearerAuth(token)
        }
        val create = client.post("/system/user/create") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"username":"operator","password":"123456","status":1}""")
        }
        val upsert = client.post("/system/user/upsert") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"username":"operator","password":"123456","status":1}""")
        }
        val update = client.put("/system/user/update") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"id":8,"username":"operator","status":1}""")
        }
        val profile = client.put("/system/user/profile/update") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"nickname":"新昵称","email":null,"mobile":null,"sex":"1","avatar":null}""")
        }
        val tree = client.get("/system/dept/tree?keyword=技术") {
            bearerAuth(token)
        }
        val departmentPage = client.get("/system/dept/page?pageNo=3&pageSize=6&status=1") {
            bearerAuth(token)
        }
        val simpleList = client.get("/system/user/simple-list") {
            bearerAuth(token)
        }
        val password = client.put("/system/user/update-password") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"id":8,"password":"123456"}""")
        }
        val mapper = jacksonObjectMapper()

        assertEquals(0, mapper.readTree(page.body<String>())["code"].asInt())
        assertEquals(2, userService.pageQuery?.pageNo)
        assertEquals(5, userService.pageQuery?.pageSize)
        assertEquals(4L, userService.pageQuery?.deptId)
        assertEquals(3L, userService.pageQuery?.roleId)
        assertEquals(4, userService.managementContexts.size)
        assertEquals(9L, userService.managementContexts.single { it.first == "create" }.second.visitTenantId)
        assertEquals(9L, userService.managementContexts.single { it.first == "upsert" }.second.visitTenantId)
        assertEquals(9L, userService.managementContexts.single { it.first == "update" }.second.visitTenantId)
        assertEquals(9L, userService.managementContexts.single { it.first == "page" }.second.visitTenantId)
        assertEquals(7L, userService.profileUserId)
        assertEquals("新昵称", userService.profileCommand?.nickname)
        assertEquals(9L, userService.profileContext?.visitTenantId)
        assertEquals(9L, userService.simpleListContext?.visitTenantId)
        assertEquals(9L, userService.passwordContext?.visitTenantId)
        assertEquals("技术", departmentService.keyword)
        assertEquals(9L, departmentService.context?.visitTenantId)
        assertEquals(3, departmentCrudService.pageNo)
        assertEquals(6, departmentCrudService.pageSize)
        assertEquals(listOf("1"), departmentCrudService.conditions["status"])
        assertEquals(true, mapper.readTree(profile.body<String>())["data"].asBoolean())
        assertEquals(true, mapper.readTree(password.body<String>())["data"].asBoolean())
        assertEquals(0, mapper.readTree(create.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(upsert.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(update.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(simpleList.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(tree.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(departmentPage.body<String>())["code"].asInt())
    }
}

private class RecordingUserService(
    private val callContextProvider: RequestCallContextProvider,
) : UserService {
    var pageQuery: UserPageQuery? = null
    var profileUserId: Long? = null
    var profileCommand: UserProfileUpdateCommand? = null
    var profileContext: CallContext? = null
    var simpleListContext: CallContext? = null
    var passwordContext: CallContext? = null
    val managementContexts = mutableListOf<Pair<String, CallContext>>()

    override suspend fun create(user: SystemUser): SystemUser {
        managementContexts += "create" to callContextProvider.current
        return user
    }

    override suspend fun upsert(user: SystemUser): SystemUser {
        managementContexts += "upsert" to callContextProvider.current
        return user
    }

    override suspend fun update(user: SystemUser): Int {
        managementContexts += "update" to callContextProvider.current
        return 1
    }

    override suspend fun findPage(query: UserPageQuery): PageResult<SystemUser> {
        pageQuery = query
        managementContexts += "page" to callContextProvider.current
        return PageResult(emptyList(), 0)
    }

    override suspend fun findSimpleList(): List<SystemUser> {
        simpleListContext = callContextProvider.current
        return emptyList()
    }

    override suspend fun updatePassword(command: UserPasswordCommand): Boolean {
        passwordContext = callContextProvider.current
        return true
    }

    override suspend fun updateStatus(command: UserStatusCommand): Boolean = true

    override suspend fun findProfile(userId: Long): SystemUser? = null

    override suspend fun updateProfile(
        userId: Long,
        command: UserProfileUpdateCommand,
    ): Boolean {
        profileUserId = userId
        profileCommand = command
        profileContext = callContextProvider.current
        return true
    }

    override suspend fun updateProfilePassword(
        userId: Long,
        command: UserProfileUpdatePasswordCommand,
    ): Boolean = true
}

private class RecordingDepartmentService(
    private val callContextProvider: RequestCallContextProvider,
) : DepartmentService {
    var keyword: String? = null
    var context: CallContext? = null

    override suspend fun findTree(keyword: String?): List<SystemDept> {
        this.keyword = keyword
        this.context = callContextProvider.current
        return emptyList()
    }

    override suspend fun findBreadcrumb(nodeId: Long): List<SystemDept> = emptyList()

    override suspend fun changeParent(command: DepartmentChangeParentCommand): Boolean = true

    override suspend fun move(command: DepartmentMoveCommand): Boolean = true
}
