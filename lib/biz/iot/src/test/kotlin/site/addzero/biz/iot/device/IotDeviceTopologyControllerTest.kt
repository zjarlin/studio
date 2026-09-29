package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.service.toTopologyResponse

import site.addzero.biz.iot.EmptyIotCatalogQueryService
import site.addzero.biz.iot.TestIotDeviceCrudService
import site.addzero.biz.iot.device.generated.controller.IotDeviceController
import site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput
import site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput
import site.addzero.biz.iot.device.generated.dto.FastTopologyInput
import site.addzero.biz.iot.device.generated.dto.IotDeviceTopologyGraphOutput
import site.addzero.biz.iot.device.generated.service.IotDeviceTopologyService


import site.addzero.biz.iot.device.generated.entity.*
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.persistence.model.BaseNodeRelation

class IotDeviceTopologyControllerTest {
    @Test
    fun `serves topology with query parameters and tenant context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingTopologyService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                7,
                1,
                9,
                setOf(
                    "GET:/iot/device/**",
                    "POST:/iot/device/**",
                    "PUT:/iot/device/**",
                    "DELETE:/iot/device/**",
                ),
                emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotDeviceController(TestIotDeviceCrudService(), service, EmptyIotCatalogQueryService, site.addzero.biz.iot.assembly.testAssemblyController()).install(this)
                }
            }
        }

        val response = client.get("/iot/device/topology?deviceId=12&depth=3&keyword=motor") {
            bearerAuth(token)
        }
        val treeResponse = client.get(
            "/iot/device/treeWithDevice?rulePlanId=21&categoryType=cable&selectParentMode=true" +
                "&keyword=main&relation=inclusion",
        ) {
            bearerAuth(token)
        }

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(HttpStatusCode.OK, treeResponse.status)
        assertEquals(0, jacksonObjectMapper().readTree(response.body<String>())["code"].asInt())
        assertEquals(12L, service.deviceId)
        assertEquals(3, service.depth)
        assertEquals("motor", service.keyword)
        assertEquals(7L, service.context?.userId)
        assertEquals(9L, service.context?.visitTenantId)
        assertEquals(21L, service.rulePlanId)
        assertEquals("cable", service.categoryType)
        assertEquals(true, service.selectParentMode)
        assertEquals("main", service.treeKeyword)
        assertEquals("inclusion", service.relation)
        assertEquals(9L, service.treeContext?.visitTenantId)
    }

    @Test
    fun `binds topology mutation bodies queries permissions and tenant context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingTopologyService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "POST:/iot/device/**",
                    "PUT:/iot/device/**",
                    "DELETE:/iot/device/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotDeviceController(TestIotDeviceCrudService(), service, EmptyIotCatalogQueryService, site.addzero.biz.iot.assembly.testAssemblyController()).install(this)
                }
            }
        }

        val saveResponse = client.post("/iot/device/topology-node") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(
                """{"rulePlanId":21,"categoryId":3,"name":"一号电缆","pid":"12","limitCurrent":16.5}""",
            )
        }
        val editResponse = client.put("/iot/device/topology-node") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(
                """{"rulePlanId":21,"deviceId":30,"nodeType":"cable","name":"二号电缆","pid":"12","limitCurrent":20.0}""",
            )
        }
        val deleteResponse = client.delete(
            "/iot/device/topology-node?rulePlanId=21&parentDeviceId=12&deviceId=30&relation=inclusion",
        ) {
            bearerAuth(token)
        }
        val fastResponse = client.post("/iot/device/fast-node") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"rulePlanId":21}""")
        }

        assertEquals(HttpStatusCode.OK, saveResponse.status)
        assertEquals(HttpStatusCode.OK, editResponse.status)
        assertEquals(HttpStatusCode.OK, deleteResponse.status)
        assertEquals(HttpStatusCode.OK, fastResponse.status)
        assertEquals(3L, service.savedCommand?.categoryId)
        assertEquals(30L, service.editedCommand?.deviceId)
        assertEquals(21L, service.deletedRulePlanId)
        assertEquals(12L, service.deletedParentDeviceId)
        assertEquals(30L, service.deletedDeviceId)
        assertEquals("inclusion", service.deletedRelation)
        assertEquals(21L, service.fastCommand?.rulePlanId)
        assertEquals(listOf(9L, 9L, 9L, 9L), service.mutationContexts.map(CallContext::visitTenantId))
    }

    @Test
    fun `builds parent and child topology nodes`() {
        val parent = IotDevice { id = 1 }
        val child = IotDevice { id = 2 }
        val relation = BaseNodeRelation {
            id = 10
            fromNodeId = parent.id
            toNodeId = child.id
        }

        val response = listOf(parent, child).toTopologyResponse(listOf(relation))

        assertEquals(listOf(2L), response.nodes.single { it.device.id == 1L }.childrenDevices.map(IotDevice::id))
        assertEquals(listOf(1L), response.nodes.single { it.device.id == 2L }.parentDevices.map(IotDevice::id))
        assertEquals(listOf(10L), response.relations.map(BaseNodeRelation::id))
    }
}
private class RecordingTopologyService(
    private val callContextProvider: RequestCallContextProvider,
) : IotDeviceTopologyService {
    var deviceId: Long? = null
    var depth: Int? = null
    var keyword: String? = null
    var context: CallContext? = null
    var rulePlanId: Long? = null
    var categoryType: String? = null
    var selectParentMode: Boolean? = null
    var treeKeyword: String? = null
    var relation: String? = null
    var treeContext: CallContext? = null
    var savedCommand: DeviceTopologyNodeSaveInput? = null
    var editedCommand: DeviceTopologyNodeSaveInput? = null
    var fastCommand: FastTopologyInput? = null
    var deletedRulePlanId: Long? = null
    var deletedParentDeviceId: Long? = null
    var deletedDeviceId: Long? = null
    var deletedRelation: String? = null
    val mutationContexts = mutableListOf<CallContext>()

    override suspend fun findTopology(
        deviceId: Long?,
        depth: Int?,
        keyword: String?,
    ): IotDeviceTopologyGraphOutput {
        this.deviceId = deviceId
        this.depth = depth
        this.keyword = keyword
        this.context = callContextProvider.current
        return IotDeviceTopologyGraphOutput(emptyList(), emptyList())
    }

    override suspend fun findTopologyTree(
        rulePlanId: Long?,
        categoryType: String?,
        selectParentMode: Boolean,
        keyword: String?,
        relation: String?,
    ): List<DeviceTreeNodeOutput> {
        this.rulePlanId = rulePlanId
        this.categoryType = categoryType
        this.selectParentMode = selectParentMode
        this.treeKeyword = keyword
        this.relation = relation
        this.treeContext = callContextProvider.current
        return emptyList()
    }

    override suspend fun saveTopologyNode(
        command: DeviceTopologyNodeSaveInput,
    ): List<DeviceTreeNodeOutput> {
        savedCommand = command
        mutationContexts += callContextProvider.current
        return emptyList()
    }

    override suspend fun editTopologyNode(
        command: DeviceTopologyNodeSaveInput,
    ): List<DeviceTreeNodeOutput> {
        editedCommand = command
        mutationContexts += callContextProvider.current
        return emptyList()
    }

    override suspend fun createFastTopology(
        command: FastTopologyInput,
    ): List<DeviceTreeNodeOutput> {
        fastCommand = command
        mutationContexts += callContextProvider.current
        return emptyList()
    }

    override suspend fun deleteTopologyNode(
        rulePlanId: Long?,
        parentDeviceId: Long?,
        deviceId: Long,
        relation: String?,
    ): List<DeviceTreeNodeOutput> {
        deletedRulePlanId = rulePlanId
        deletedParentDeviceId = parentDeviceId
        deletedDeviceId = deviceId
        deletedRelation = relation
        mutationContexts += callContextProvider.current
        return emptyList()
    }
}
