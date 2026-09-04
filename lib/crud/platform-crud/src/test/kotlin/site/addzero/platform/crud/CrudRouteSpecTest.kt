package site.addzero.platform.crud

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.put
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CommonResult
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.routing.controller.installCrud
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.crud.entity.service.CrudOperations
import site.addzero.platform.crud.tree.model.CrudTreeBreadcrumb
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class CrudRouteSpecTest {
    @Test
    fun `simple list aliases pass query conditions and ignore pagination`() = testApplication {
        val mapper = jacksonObjectMapper()
        application {
            configurePlatformWeb()
            routing {
                installCrud(
                    CrudRouteSpec(
                        path = "/public/example",
                        authenticated = false,
                        entityClass = UserPayload::class,
                        operations = UserOperations,
                        objectMapper = mapper,
                        enabledOperations = setOf(CrudRouteOperation.SIMPLE_LIST),
                    ),
                )
            }
        }

        listOf(
            "/simple-list",
            "/list",
            "/list-all",
            "/list-by-condition",
            "/list-simple",
            "/list-all-simple",
        ).forEach { suffix ->
            val response = client.get("/public/example$suffix?nickname=Alice&pageNo=1&pageSize=100")
            val body = mapper.readTree(response.body<String>())
            assertEquals(0, body["code"].asInt())
            assertEquals("Alice", body["data"][0]["nickname"].asString())
            assertEquals(mapOf("nickname" to listOf("Alice")), UserOperations.simpleListConditions)
        }
    }

    @Test
    fun `anonymous CRUD skips JWT and permission checks`() = testApplication {
        val mapper = jacksonObjectMapper()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    installCrud(
                        CrudRouteSpec(
                            path = "/public/example",
                            authenticated = false,
                            entityClass = UserPayload::class,
                            operations = UserOperations,
                            objectMapper = mapper,
                            enabledOperations = setOf(CrudRouteOperation.CREATE),
                        ),
                    )
                }
            }
        }

        val response = client.post("/public/example/create") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("{\"id\":9,\"nickname\":\"Anonymous\"}")
        }

        assertEquals("Anonymous", mapper.readTree(response.body<String>())["data"]["nickname"].asString())
    }

    @Test
    fun `disabled generated operation can be replaced by handwritten route`() {
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "POST:/system/user/create",
                    "PUT:/system/user/update",
                    "POST:/system/user/list-by-condition",
                    "GET:/system/user/page",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        val mapper = jacksonObjectMapper()

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        installCrud(
                            CrudRouteSpec(
                                path = "/system/user",
                                entityClass = UserPayload::class,
                                operations = UserOperations,
                                objectMapper = mapper,
                                enabledOperations = setOf(
                                    CrudRouteOperation.CREATE,
                                    CrudRouteOperation.LIST_BY_CONDITION,
                                    CrudRouteOperation.PAGE,
                                ),
                            ),
                        )
                        put("/system/user/update") {
                            val response = CommonResult.success("handwritten")
                            call.respond(response)
                        }
                    }
                }
            }

            val created = client.post("/system/user/create") {
                bearerAuth(token)
                header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
                setBody("{\"id\":7,\"nickname\":\"Alice\"}")
            }
            val updated = client.put("/system/user/update") {
                bearerAuth(token)
                header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
                setBody("{\"id\":7,\"nickname\":\"Bob\"}")
            }
            val filtered = client.post("/system/user/list-by-condition") {
                bearerAuth(token)
                header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
                setBody("{\"id\":8,\"nickname\":\"Carol\"}")
            }
            val page = client.get("/system/user/page?pageNo=2&pageSize=5&nickname=Dave") {
                bearerAuth(token)
            }

            assertEquals("Alice", mapper.readTree(created.body<String>())["data"]["nickname"].asString())
            assertEquals("handwritten", mapper.readTree(updated.body<String>())["data"].asString())
            assertEquals("Carol", mapper.readTree(filtered.body<String>())["data"][0]["nickname"].asString())
            assertEquals("Dave", mapper.readTree(page.body<String>())["data"]["list"][0]["nickname"].asString())
        }
    }

    @Test
    fun `tree metadata installs tree management routes`() {
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 2,
                userType = 1,
                tenantId = 10,
                permissions = setOf(
                    "GET:/iot/category/tree",
                    "GET:/iot/category/breadcrumb",
                    "PUT:/iot/category/move",
                    "PUT:/iot/category/change-parent",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        val mapper = jacksonObjectMapper()
        val operations = TreeOperations()

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        installCrud(
                            CrudRouteSpec(
                                path = "/iot/category",
                                entityClass = TreePayload::class,
                                operations = operations,
                                objectMapper = mapper,
                                enabledOperations = setOf(CrudRouteOperation.TREE),
                            ),
                        )
                    }
                }
            }

            val tree = client.get("/iot/category/tree?keyword=车间") {
                bearerAuth(token)
            }
            val breadcrumb = client.get("/iot/category/breadcrumb?nodeId=2") {
                bearerAuth(token)
            }
            val moved = client.put("/iot/category/move") {
                bearerAuth(token)
                header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
                setBody("""{"sourceId":2,"targetId":1,"dropType":"inner"}""")
            }
            val changed = client.put("/iot/category/change-parent") {
                bearerAuth(token)
                header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
                setBody("""{"nodeId":2,"parentId":0}""")
            }

            assertEquals("车间", mapper.readTree(tree.body<String>())["data"][0]["name"].asString())
            assertEquals("根节点 / 子节点", mapper.readTree(breadcrumb.body<String>())["data"]["breadcrumbText"].asString())
            assertEquals(true, mapper.readTree(moved.body<String>())["data"].asBoolean())
            assertEquals(true, mapper.readTree(changed.body<String>())["data"].asBoolean())
            assertEquals(CrudTreeMoveCommand(2, 1, "inner"), operations.moveCommand)
            assertEquals(CrudTreeChangeParentCommand(2, 0), operations.changeParentCommand)
        }
    }
}

private data class UserPayload(val id: Long, val nickname: String)

private object UserOperations : CrudOperations<UserPayload> {
    var simpleListConditions: Map<String, List<String>> = emptyMap()

    override suspend fun create(entity: UserPayload): UserPayload = entity

    override suspend fun upsert(entity: UserPayload): UserPayload = entity
    override suspend fun update(entity: UserPayload): Int = 1
    override suspend fun delete(id: Long): Boolean = true
    override suspend fun deleteList(ids: List<Long>): Boolean = true
    override suspend fun findById(id: Long): UserPayload? = null
    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<UserPayload> = PageResult(
        list = listOf(UserPayload(pageNo.toLong(), conditions["nickname"].orEmpty().first())),
        total = pageSize.toLong(),
    )
    override suspend fun simpleList(
        conditions: Map<String, List<String>>,
    ): List<UserPayload> {
        simpleListConditions = conditions
        return listOf(UserPayload(1, conditions["nickname"].orEmpty().first()))
    }
    override suspend fun listByCondition(condition: UserPayload?): List<UserPayload> =
        listOfNotNull(condition)
}

private data class TreePayload(val id: Long, val name: String)

private class TreeOperations : CrudOperations<TreePayload> {
    lateinit var moveCommand: CrudTreeMoveCommand
    lateinit var changeParentCommand: CrudTreeChangeParentCommand

    override suspend fun create(entity: TreePayload): TreePayload = entity
    override suspend fun upsert(entity: TreePayload): TreePayload = entity
    override suspend fun update(entity: TreePayload): Int = 1
    override suspend fun delete(id: Long): Boolean = true
    override suspend fun deleteList(ids: List<Long>): Boolean = true
    override suspend fun findById(id: Long): TreePayload? = null
    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<TreePayload> = PageResult(emptyList(), 0)

    override suspend fun simpleList(
        conditions: Map<String, List<String>>,
    ): List<TreePayload> = emptyList()
    override suspend fun listByCondition(condition: TreePayload?): List<TreePayload> = emptyList()

    override suspend fun tree(keyword: String?): List<TreePayload> =
        listOf(TreePayload(1, checkNotNull(keyword)))

    override suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<TreePayload> =
        CrudTreeBreadcrumb(
            nodeId = nodeId,
            nodes = listOf(TreePayload(1, "根节点"), TreePayload(2, "子节点")),
            breadcrumbText = "根节点 / 子节点",
        )

    override suspend fun move(command: CrudTreeMoveCommand): Boolean {
        moveCommand = command
        return true
    }

    override suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean {
        changeParentCommand = command
        return true
    }
}
