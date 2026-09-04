package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.TestIotDeviceCategoryCrudService
import site.addzero.biz.iot.device.generated.entity.IotDeviceCategory
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.crud.graph.service.GraphOperations
import site.addzero.platform.crud.graph.model.GraphQuery
import site.addzero.platform.lowcode.GraphController
import site.addzero.platform.persistence.model.BaseNodeRelation
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotDeviceCategoryGraphControllerTest {
    @Test
    fun `graph controller exposes tree and move compatibility endpoints`() = testApplication {
        val service = TestIotDeviceCategoryCrudService()
        val operations = CategoryGraphOperations()
        val controller = CategoryGraphController(service, operations)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/iot/device-category/**",
                    "PUT:/iot/device-category/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    controller.install(this)
                }
            }
        }

        val response = client.get("/iot/device-category/tree?namespace=iot") {
            bearerAuth(token)
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("iot", operations.query?.namespace)
        assertEquals(1L, body["data"][0]["id"].asLong())
        assertEquals("根分类", body["data"][0]["name"].asString())
        assertEquals(2L, body["data"][0]["children"][0]["id"].asLong())
        assertEquals("子分类", body["data"][0]["children"][0]["name"].asString())
        assertEquals(null, body["data"][0].get("node"))

        val command = CrudTreeMoveCommand(
            sourceId = 2073968970064535552,
            targetId = 2073967733566939136,
            dropType = "inner",
        )
        val moveResponse = client.put("/iot/device-category/move") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(
                """{"sourceId":"2073968970064535552","targetId":"2073967733566939136","dropType":"inner"}""",
            )
        }
        val moveBody = jacksonObjectMapper().readTree(moveResponse.body<String>())

        assertEquals(HttpStatusCode.OK, moveResponse.status)
        assertEquals(true, moveBody["data"].asBoolean())
        assertEquals(null, service.moveCommand)
        assertEquals(command, operations.moveCommand)
    }
}

private class CategoryGraphController(
    override val service: TestIotDeviceCategoryCrudService,
    override val graphOperations: GraphOperations<IotDeviceCategory>,
) : GraphController<IotDeviceCategory> {
    override val routeKey = "/iot/device-category"
}

private class CategoryGraphOperations : GraphOperations<IotDeviceCategory> {
    var query: GraphQuery? = null
    var moveCommand: CrudTreeMoveCommand? = null

    override suspend fun findGraph(query: GraphQuery): Graph<IotDeviceCategory> {
        this.query = query
        return Graph(
            namespace = query.namespace,
            graphId = query.graphId,
            graphVersion = 1,
            nodes = listOf(category(1, "根分类"), category(2, "子分类")),
            relations = listOf(
                BaseNodeRelation {
                    id = 10
                    graphVersion = 1
                    fromNodeId = 1
                    toNodeId = 2
                    relation = "contains"
                },
            ),
        )
    }

    override suspend fun move(command: CrudTreeMoveCommand): Boolean {
        moveCommand = command
        return true
    }
}

private fun category(id: Long, name: String): IotDeviceCategory = IotDeviceCategory {
    this.id = id
    this.name = name
    namespace = "iot"
    nodeType = "DEVICE_CATEGORY"
}
