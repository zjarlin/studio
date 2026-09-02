@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.starter.openapi

import tools.jackson.databind.ObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.describe
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeSchemaProperty
import site.addzero.platform.lowcode.generator.LsiLowcodeApiBody
import site.addzero.platform.lowcode.generator.LsiLowcodeApiSchema
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.lowcode.generator.LsiLowcodeDtoRef
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.starter.web.ApiRoutePrefix
import site.addzero.starter.web.installApiControllers

class LowcodeOpenApiControllerTest {
    private val objectMapper = ObjectMapper()

    @Test
    fun `infers request body from handwritten receive type`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                post("/inferred-body") {
                    val request = call.receive<InferredBodyRequest>()
                    val response = InferredBodyResponse(request.title)
                    call.respond(response)
                }
                installOpenApiController()
            }
        }

        val document = objectMapper.readTree(client.get("/v3/api-docs").body<String>())
        val operation = document["paths"]["/inferred-body"]["post"]
        val requestSchemaRef = operation["requestBody"]["content"]["application/json"]["schema"]["\$ref"].asString()
        val requestSchemaName = requestSchemaRef.substringAfterLast('/')
        val requestSchema = document["components"]["schemas"][requestSchemaName]

        assertEquals("#/components/schemas/InferredBodyRequest", requestSchemaRef)
        assertTrue(requestSchema["properties"].isObject, requestSchema.toPrettyString())
        assertEquals("string", requestSchema["properties"]["title"]["type"].asString())
        assertEquals(listOf("title"), requestSchema["required"].values().map { property -> property.asString() })
    }

    @Test
    fun `documents existing REST and excludes audit fields from update requests`() = testApplication {
        val apiPrefix = ApiRoutePrefix.parse("/admin-api")
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(apiPrefix) {
                    installOpenApiController(
                        lowcodeContracts = listOf(patrolPlanContract()),
                        apiPrefix = apiPrefix,
                    )
                }
            }
        }

        val response = client.get("/admin-api/v3/api-docs")
        val document = objectMapper.readTree(response.body<String>())
        val createOperation = document["paths"]["/admin-api/iot/patrol-plan/create"]["post"]

        assertEquals(200, response.status.value)
        assertEquals("新增巡检计划", createOperation["summary"].asString())
        assertEquals(
            listOf("巡检计划"),
            createOperation["tags"].values().asSequence().map { tag -> tag.asString() }.toList(),
        )
        assertFalse(document["paths"].has("/admin-api/iot/inspection-domain/plan/create"))
        assertEquals(
            "#/components/schemas/iotPatrolPlan_entity",
            createOperation["requestBody"]["content"]["application/json"]["schema"]["\$ref"].asString(),
        )
        assertFalse(document["paths"].has("/iot/patrol-plan/create"))

        val schemas = document["components"]["schemas"]
        assertEquals(
            "#/components/schemas/example_iot_PatrolPlan",
            schemas["iotPatrolPlan_entity"]["\$ref"].asString(),
        )
        val updateSchema = schemas["example_iot_PatrolPlanUpdateRequest"]
        assertEquals(
            listOf("id"),
            updateSchema["required"].values().asSequence().map { property -> property.asString() }.toList(),
        )
        assertTrue(updateSchema["properties"].has("id"))
        assertTrue(updateSchema["properties"].has("planName"))
        listOf("createTime", "updateTime", "creator", "updater").forEach { property ->
            assertFalse(updateSchema["properties"].has(property))
        }
        assertEquals(
            "#/components/schemas/example_iot_PatrolPlanUpdateRequest",
            document["paths"]["/admin-api/iot/patrol-plan/update"]["put"]
                ["requestBody"]["content"]["application/json"]["schema"]["\$ref"].asString(),
        )
    }

    @Test
    fun `reads current lowcode contracts for every document request`() = testApplication {
        var contracts = emptyList<LowcodeRestContract>()
        application {
            configurePlatformWeb()
            routing {
                installOpenApiController(lowcodeContractProvider = { contracts })
            }
        }

        val initial = objectMapper.readTree(client.get("/v3/api-docs").body<String>())
        contracts = listOf(patrolPlanContract())
        val updated = objectMapper.readTree(client.get("/v3/api-docs").body<String>())

        assertFalse(initial["paths"].has("/iot/patrol-plan/update"))
        assertTrue(updated["paths"].has("/iot/patrol-plan/update"))
    }

    @Test
    fun `documents interceptor authentication and explicit anonymous routes`() = testApplication {
        val apiPrefix = ApiRoutePrefix.ROOT
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                installApiControllers(apiPrefix) {
                    get("/guarded") {}.describe { summary = "受保护接口" }
                    allowAnonymous {
                        get("/public") {}.describe { summary = "公开接口" }
                    }
                    installOpenApiController(apiPrefix = apiPrefix)
                }
            }
        }

        val document = objectMapper.readTree(client.get("/v3/api-docs").body<String>())
        val guarded = document["paths"]["/guarded"]["get"]
        val public = document["paths"]["/public"]["get"]

        assertTrue(guarded["security"][0]["jwt"].isArray)
        assertEquals("GET:/guarded", guarded["x-permission"].asString())
        assertFalse(public.has("security"))
        assertFalse(public.has("x-permission"))
        assertEquals("bearer", document["components"]["securitySchemes"]["jwt"]["scheme"].asString())
    }

    private fun patrolPlanContract(): LowcodeRestContract = LowcodeRestContract(
        modelName = "巡检计划",
        modelCode = "iotPatrolPlan",
        schemaName = "example_iot_PatrolPlan",
        path = "/iot/patrol-plan",
        enabledOperations = setOf("UPDATE"),
        properties = listOf(
            LowcodeSchemaProperty(
                name = "id",
                type = "integer",
                format = "int64",
                required = true,
                identifier = true,
                createWritable = false,
            ),
            auditProperty("createTime", required = true),
            auditProperty("updateTime"),
            auditProperty("creator"),
            auditProperty("updater"),
            LowcodeSchemaProperty(
                name = "planName",
                type = "string",
                required = true,
            ),
        ),
        customOperations = listOf(
            LsiLowcodeCustomOperation(
                operationCode = "createPatrolPlanService",
                name = "创建巡检计划内部服务",
                path = "/iot/inspection-domain/plan/create",
                method = LowcodeHttpMethod.POST,
                transport = LowcodeOperationTransport.INTERNAL,
                implementation = LowcodeOperationImplementation.SERVICE_ONLY,
            ),
            LsiLowcodeCustomOperation(
                operationCode = "createPatrolPlan",
                name = "新增巡检计划",
                path = "/iot/patrol-plan/create",
                method = LowcodeHttpMethod.POST,
                requestBody = LsiLowcodeApiBody(
                    schema = LsiLowcodeApiSchema(typeRef = LsiLowcodeDtoRef("iotPatrolPlan")),
                ),
                implementation = LowcodeOperationImplementation.EXISTING_REST,
            ),
        ),
    )

    private fun auditProperty(
        name: String,
        required: Boolean = false,
    ): LowcodeSchemaProperty = LowcodeSchemaProperty(
        name = name,
        type = "string",
        required = required,
        createWritable = false,
        updateWritable = false,
    )
}

private data class InferredBodyRequest(
    val title: String,
)

private data class InferredBodyResponse(
    val title: String,
)
