package site.addzero.biz.iot
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.controller.IotDeviceController
import site.addzero.biz.iot.device.generated.dto.DeviceNodeTypeTreeOutput
import site.addzero.biz.iot.product.generated.service.IotCatalogQueryService
import site.addzero.biz.iot.product.generated.service.buildPowerTopologyCategoryTypeTree
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotCatalogControllerTest {
    @Test
    fun `exposes node types and recent addresses through device controller`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingIotCatalogQueryService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("GET:/iot/device/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotDeviceController(TestIotDeviceCrudService(), EmptyIotDeviceTopologyService, service, site.addzero.biz.iot.assembly.testAssemblyController()).install(this)
                }
            }
        }

        val nodeTypes = client.get("/iot/device/nodeType") { bearerAuth(token) }
        val recentAddresses = client.get("/iot/device/recent-addresses") { bearerAuth(token) }

        assertEquals(HttpStatusCode.OK, nodeTypes.status)
        assertEquals(HttpStatusCode.OK, recentAddresses.status)
        assertEquals(1, service.contexts.size)
        assertEquals(7L, service.contexts.single().userId)
        assertEquals(9L, service.contexts.single().visitTenantId)
        val body = jacksonObjectMapper().readTree(nodeTypes.body<String>())
        assertEquals("substation", body["data"][0]["code"].asString())
        assertEquals("low_voltage", body["data"][0]["children"][0]["code"].asString())
    }

    @Test
    fun `builds power topology hierarchy without category ids`() {
        val tree = buildPowerTopologyCategoryTypeTree()
        val root = tree.single()
        val lowVoltage = root.children.single()

        assertEquals("substation", root.code)
        assertEquals("low_voltage", lowVoltage.code)
        assertEquals(listOf("switch", "cable", "cabinet"), lowVoltage.children.map { node -> node.code })
        assertFalse(jacksonObjectMapper().valueToTree<tools.jackson.databind.JsonNode>(tree).toString().contains("categoryId"))
    }
}

private class RecordingIotCatalogQueryService(
    private val callContextProvider: RequestCallContextProvider,
) : IotCatalogQueryService {
    val contexts = mutableListOf<CallContext>()

    override suspend fun findPowerTopologyCategoryTypeTree(): List<DeviceNodeTypeTreeOutput> =
        buildPowerTopologyCategoryTypeTree()

    override suspend fun findRecentDeviceAddresses(): List<String> {
        contexts += callContextProvider.current
        return emptyList()
    }
}
