package site.addzero.platform.lowcode

import io.ktor.client.request.get
import io.ktor.client.request.bearerAuth
import io.ktor.client.statement.bodyAsText
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import tools.jackson.module.kotlin.jacksonObjectMapper
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class LowcodeCustomOperationControllerTest {
    @Test
    fun `dynamic REST resolves current operation and path parameters`() = testApplication {
        var functionCode = "demo.first"
        val executor = object : StoredFunctionExecutor {
            override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
                mapOf("function" to functionCode, "orderId" to arguments["orderId"])
        }
        val resolver = object : DynamicOperationResolver {
            override fun resolve(method: LowcodeHttpMethod, path: String): DynamicOperation? {
                if (method != LowcodeHttpMethod.GET || path != "/orders/42/confirm") return null
                return DynamicOperation(
                    ownerSchemaName = "demo_OrderService",
                    operation = LsiLowcodeCustomOperation(
                        operationCode = "confirm",
                        name = "确认订单",
                        path = "/orders/{orderId}/confirm",
                        method = LowcodeHttpMethod.GET,
                        authenticated = true,
                        parameters = listOf(
                            site.addzero.platform.lowcode.generator.LsiLowcodeApiParameter(
                                name = "orderId",
                                location = site.addzero.platform.lowcode.generator.LowcodeApiParameterLocation.PATH,
                                required = true,
                                schema = site.addzero.platform.lowcode.generator.LsiLowcodeApiSchema(type = "integer"),
                            ),
                        ),
                        storedFunctionCode = functionCode,
                    ),
                    pathParameters = mapOf("orderId" to "42"),
                )
            }
        }
        application {
            configurePlatformWeb()
            routing { installDynamicOperations(listOf(resolver), executor) }
        }

        val first = jacksonObjectMapper().readTree(client.get("/orders/42/confirm").bodyAsText())
        functionCode = "demo.second"
        val second = jacksonObjectMapper().readTree(client.get("/orders/42/confirm").bodyAsText())

        assertEquals("demo.first", first["data"]["function"].asString())
        assertEquals(42, first["data"]["orderId"].asInt())
        assertEquals("demo.second", second["data"]["function"].asString())
        assertEquals(404, client.get("/orders/42/cancel").businessCode())
    }

    @Test
    fun `dynamic HTTP handles unmatched paths without replacing compiled routes`() = testApplication {
        val resolver = object : DynamicHttpOperationResolver {
            override fun resolve(method: LowcodeHttpMethod, path: String): DynamicHttpOperation? {
                if (method != LowcodeHttpMethod.GET || path !in setOf("/records/page", "/compiled/page")) {
                    return null
                }
                return DynamicHttpOperation { call -> call.respondText("dynamic") }
            }
        }
        val executor = object : StoredFunctionExecutor {
            override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
                error("不应执行数据库函数")
        }
        application {
            routing {
                get("/compiled/page") { call.respondText("compiled") }
                installDynamicOperations(
                    resolvers = emptyList(),
                    executor = executor,
                    httpResolvers = listOf(resolver),
                )
            }
        }

        assertEquals("dynamic", client.get("/records/page").bodyAsText())
        assertEquals("compiled", client.get("/compiled/page").bodyAsText())
    }

    @Test
    fun `responds operation payload according to its envelope contract`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/wrapped") {
                    val response = mapOf("value" to "wrapped")
                    call.respondOperationPayload(response, responseEnvelope = true)
                }
                get("/raw") {
                    val response = mapOf("value" to "raw")
                    call.respondOperationPayload(response, responseEnvelope = false)
                }
                get("/nullable") {
                    call.respondOperationPayload(null, responseEnvelope = true)
                }
            }
        }

        val mapper = jacksonObjectMapper()
        val wrapped = mapper.readTree(client.get("/wrapped").bodyAsText())
        val raw = mapper.readTree(client.get("/raw").bodyAsText())
        val nullable = mapper.readTree(client.get("/nullable").bodyAsText())

        assertEquals("wrapped", wrapped["data"]["value"].asString())
        assertEquals("raw", raw["value"].asString())
        assertEquals(false, raw.has("code"))
        assertEquals(true, nullable["data"].isNull)
    }

    @Test
    fun `enforces contract authentication and permission before handler`() {
        val publicOperation = LsiLowcodeCustomOperation(
            operationCode = "publicPing",
            name = "公开探活",
            path = "/custom/public-ping",
            method = LowcodeHttpMethod.GET,
            authenticated = false,
        )
        val adminOperation = LsiLowcodeCustomOperation(
            operationCode = "adminPing",
            name = "管理探活",
            path = "/custom/admin-ping",
            method = LowcodeHttpMethod.GET,
            authenticated = true,
        )
        val contract = LowcodeRestContract(
            modelName = "Demo",
            schemaName = "example_demo_DemoService",
            path = "/custom",
            enabledOperations = emptySet(),
            properties = emptyList(),
            customOperations = listOf(publicOperation, adminOperation),
        )
        val handlers = listOf(publicOperation, adminOperation).associate { operation ->
            val operationKey = operation.operationKey(contract.schemaName)
            operationKey to object : LowcodeCustomOperationHandler {
                override val operationKey: String = operationKey

                override suspend fun handleHttp(call: ApplicationCall) {
                    call.respondText("pong")
                }
            }
        }
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        fun token(permissions: Set<String>): String = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = 1,
                permissions = permissions,
                roles = emptySet(),
            ),
        ).accessToken

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        installCustomOperations(contract, handlers)
                    }
                }
            }

            assertEquals("pong", client.get(publicOperation.path).bodyAsText())
            assertEquals(401, client.get(adminOperation.path).businessCode())
            assertEquals(403, client.get(adminOperation.path) { bearerAuth(token(emptySet())) }.businessCode())
            assertEquals("pong", client.get(adminOperation.path) { bearerAuth(token(setOf("*:*"))) }.bodyAsText())
            assertEquals(403, client.get(adminOperation.path) {
                bearerAuth(token(setOf("demo:ping:query")))
            }.businessCode())
            assertEquals(
                "pong",
                client.get(adminOperation.path) { bearerAuth(token(setOf("GET:/custom/admin-ping"))) }.bodyAsText(),
            )
        }
    }

    @Test
    fun `installs metadata-defined HTTP operation through generated extension contract`() = testApplication {
        val operation = LsiLowcodeCustomOperation(
            operationCode = "ping",
            name = "探活",
            path = "/custom/ping",
            method = LowcodeHttpMethod.GET,
            authenticated = false,
        )
        val contract = LowcodeRestContract(
            modelName = "Demo",
            schemaName = "site_addzero_demo_Demo",
            path = "/demo",
            enabledOperations = emptySet(),
            properties = emptyList(),
            customOperations = listOf(operation),
        )
        val handler = object : LowcodeCustomOperationHandler {
            override val operationKey: String = operation.operationKey(contract.schemaName)

            override suspend fun handleHttp(call: ApplicationCall) {
                call.respondText("pong")
            }
        }
        application {
            routing {
                installCustomOperations(contract, mapOf(handler.operationKey to handler))
            }
        }

        val response = client.get("/custom/ping")

        assertEquals(200, response.status.value)
        assertEquals("pong", response.bodyAsText())
    }

    @Test
    fun `executes a stored function operation with request parameters`() = testApplication {
        val operation = LsiLowcodeCustomOperation(
            operationCode = "echo",
            name = "函数回显",
            path = "/custom/echo",
            method = LowcodeHttpMethod.GET,
            authenticated = false,
            parameters = listOf(
                site.addzero.platform.lowcode.generator.LsiLowcodeApiParameter(
                    name = "name",
                    location = site.addzero.platform.lowcode.generator.LowcodeApiParameterLocation.QUERY,
                    schema = site.addzero.platform.lowcode.generator.LsiLowcodeApiSchema(type = "string"),
                ),
                site.addzero.platform.lowcode.generator.LsiLowcodeApiParameter(
                    name = "count",
                    location = site.addzero.platform.lowcode.generator.LowcodeApiParameterLocation.QUERY,
                    schema = site.addzero.platform.lowcode.generator.LsiLowcodeApiSchema(type = "integer"),
                ),
            ),
            storedFunctionCode = "demo.echo",
        )
        val contract = LowcodeRestContract(
            modelName = "Demo",
            schemaName = "site_addzero_demo_Demo",
            path = "/demo",
            enabledOperations = emptySet(),
            properties = emptyList(),
            customOperations = listOf(operation),
        )
        val executor = object : StoredFunctionExecutor {
            override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
                mapOf("function" to functionCode, "name" to arguments["name"], "count" to arguments["count"])
        }
        application {
            configurePlatformWeb()
            routing {
                installStoredFunctionOperations(contract, executor)
            }
        }

        val response = client.get("/custom/echo?name=studio&count=3")
        val body = jacksonObjectMapper().readTree(response.bodyAsText())

        assertEquals(200, response.status.value)
        assertEquals("demo.echo", body["data"]["function"].asString())
        assertEquals("studio", body["data"]["name"].asString())
        assertEquals(3, body["data"]["count"].asInt())
    }

    @Test
    fun `does not install existing REST documentation operation`() = testApplication {
        val operation = LsiLowcodeCustomOperation(
            operationCode = "existingPing",
            name = "既有探活接口",
            path = "/custom/existing-ping",
            method = LowcodeHttpMethod.GET,
            implementation = LowcodeOperationImplementation.EXISTING_REST,
            authenticated = false,
        )
        val contract = LowcodeRestContract(
            modelName = "Demo",
            schemaName = "site_addzero_demo_Demo",
            path = "/demo",
            enabledOperations = emptySet(),
            properties = emptyList(),
            customOperations = listOf(operation),
        )
        application {
            routing {
                installCustomOperations(contract, emptyMap())
            }
        }

        assertEquals(404, client.get(operation.path).status.value)
    }
}

private suspend fun io.ktor.client.statement.HttpResponse.businessCode(): Int =
    jacksonObjectMapper().readTree(bodyAsText())["code"].asInt()
