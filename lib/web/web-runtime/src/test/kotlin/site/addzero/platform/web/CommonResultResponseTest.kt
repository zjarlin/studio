package site.addzero.platform.web

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.application.call
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.install
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.request.receive
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import io.ktor.server.util.getValue
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CommonResult

private val ReplaceResultBody = createApplicationPlugin("ReplaceResultBody") {
    onCallRespond { _, body ->
        if (body is CommonResult<*>) {
            transformBody { mapOf("translated" to body.data) }
        }
    }
}

class CommonResultResponseTest {
    @Test
    fun `wraps ordinary respond body`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/file") {
                    val response = ExampleFile(id = 7, name = "manual.txt")
                    call.respond(response)
                }
                get("/name") {
                    call.respond("manual.txt")
                }
                get("/flag") {
                    call.respond(true)
                }
                getMapping("/mapping") {
                    "mapped-get"
                }
                postMapping<String?>("/mapping") {
                    null
                }
                putMapping("/mapping") {
                    "mapped-put"
                }
                patchMapping("/mapping") {
                    "mapped-patch"
                }
                deleteMapping("/mapping") {
                    "mapped-delete"
                }
            }
        }

        val mapper = jacksonObjectMapper()
        val json = mapper.readTree(client.get("/file").body<String>())
        val nameJson = mapper.readTree(client.get("/name").body<String>())
        val flagJson = mapper.readTree(client.get("/flag").body<String>())
        val mappedGetJson = mapper.readTree(client.get("/mapping").body<String>())
        val nullableJson = mapper.readTree(client.post("/mapping").body<String>())
        val mappedPutJson = mapper.readTree(client.put("/mapping").body<String>())
        val mappedPatchJson = mapper.readTree(client.patch("/mapping").body<String>())
        val mappedDeleteJson = mapper.readTree(client.delete("/mapping").body<String>())

        assertEquals(0, json["code"].asInt())
        assertEquals(7, json["data"]["id"].asInt())
        assertEquals("manual.txt", json["data"]["name"].asString())
        assertEquals("manual.txt", nameJson["data"].asString())
        assertTrue(flagJson["data"].asBoolean())
        assertEquals("mapped-get", mappedGetJson["data"].asString())
        assertTrue(nullableJson["data"].isNull)
        assertEquals("mapped-put", mappedPutJson["data"].asString())
        assertEquals("mapped-patch", mappedPatchJson["data"].asString())
        assertEquals("mapped-delete", mappedDeleteJson["data"].asString())
    }

    @Test
    fun `preserves explicit result and raw responses`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/result") {
                    val response = CommonResult.success("ready")
                    call.respond(response)
                }
                get("/raw-object") {
                    val response = mapOf("status" to "UP")
                    call.respondRaw(response)
                }
                get("/raw-text") {
                    call.respondText("ready")
                }
                get("/no-content") {
                    call.respond(HttpStatusCode.NoContent)
                }
            }
        }

        val mapper = jacksonObjectMapper()
        val result = mapper.readTree(client.get("/result").body<String>())
        val rawObject = mapper.readTree(client.get("/raw-object").body<String>())

        assertEquals("ready", result["data"].asString())
        assertTrue(result["data"].isString)
        assertEquals("UP", rawObject["status"].asString())
        assertFalse(rawObject.has("code"))
        assertEquals("ready", client.get("/raw-text").body<String>())
        assertEquals(HttpStatusCode.NoContent, client.get("/no-content").status)
    }

    @Test
    fun `not found response preserves HTTP status and error code`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/missing") {
                    call.respond(HttpStatusCode.NotFound)
                }
            }
        }

        val response = client.get("/missing")
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.NotFound, response.status)
        assertEquals(HttpStatusCode.NotFound.value, json["code"].asInt())
        assertEquals("请求地址不存在", json["msg"].asString())
    }

    @Test
    fun `does not wrap result transformed by another response plugin`() = testApplication {
        application {
            install(ReplaceResultBody)
            configurePlatformWeb()
            routing {
                get("/translated-result") {
                    val response = CommonResult.success("ready")
                    call.respond(response)
                }
            }
        }

        val json = jacksonObjectMapper().readTree(client.get("/translated-result").body<String>())

        assertEquals("ready", json["translated"].asString())
        assertFalse(json.has("code"))
    }

    @Test
    fun `default error response includes request id and complete stack trace`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/failure") {
                    throw IllegalStateException("outer failure", IllegalArgumentException("root failure"))
                }
            }
        }

        val response = client.get("/failure")
        val json = jacksonObjectMapper().readTree(response.body<String>())
        val requestId = response.headers[UNHANDLED_ERROR_REQUEST_ID_HEADER]

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(requestId?.isNotBlank() == true)
        assertEquals(500, json["code"].asInt())
        assertTrue(json["msg"].asString().contains("请求标识：$requestId"))
        assertTrue(json["msg"].asString().contains("IllegalStateException: outer failure"))
        assertTrue(json["msg"].asString().contains("Caused by: java.lang.IllegalArgumentException: root failure"))
    }

    @Test
    fun `explicitly disabled error details keep request id and hide exception details`() = testApplication {
        application {
            configurePlatformWeb(exceptionDetailsEnabled = false)
            routing {
                get("/failure") {
                    throw IllegalStateException("internal detail")
                }
            }
        }

        val response = client.get("/failure")
        val json = jacksonObjectMapper().readTree(response.body<String>())
        val requestId = response.headers[UNHANDLED_ERROR_REQUEST_ID_HEADER]

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(requestId?.isNotBlank() == true)
        assertEquals("系统异常，请求标识：$requestId", json["msg"].asString())
        assertFalse(json["msg"].asString().contains("internal detail"))
    }

    @Test
    fun `invalid request body is reported as a client error`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                post("/input") {
                    val response = call.receive<ExampleInput>()
                    call.respond(response)
                }
            }
        }

        val emptyJsonResponse = client.post("/input") {
            contentType(ContentType.Application.Json)
            setBody("")
        }
        val missingBodyResponse = client.post("/input")

        listOf(emptyJsonResponse, missingBodyResponse).forEach { response ->
            val json = jacksonObjectMapper().readTree(response.body<String>())
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(400, json["code"].asInt())
            assertEquals("请求体缺失、格式错误或 Content-Type 不受支持", json["msg"].asString())
            assertFalse(response.headers.contains(UNHANDLED_ERROR_REQUEST_ID_HEADER))
        }
    }

    @Test
    fun `argument validation reports a client error without a stack trace`() = testApplication {
        application {
            configurePlatformWeb()
            routing { get("/invalid") { require(false) { "配置参数不合法" } } }
        }
        val response = client.get("/invalid")
        val json = jacksonObjectMapper().readTree(response.body<String>())
        assertEquals(400, json["code"].asInt())
        assertEquals("配置参数不合法", json["msg"].asString())
        assertFalse(response.headers.contains(UNHANDLED_ERROR_REQUEST_ID_HEADER))
    }

    @Test
    fun `typed route parameters are reported as client errors`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/query") {
                    val projectId: Long by call.queryParameters
                    call.respond(projectId)
                }
                get("/path/{id}") {
                    val id: Long by call.pathParameters
                    call.respond(id)
                }
            }
        }

        val mapper = jacksonObjectMapper()
        val missing = mapper.readTree(client.get("/query").body<String>())
        val invalidQuery = mapper.readTree(client.get("/query?projectId=invalid").body<String>())
        val invalidPath = mapper.readTree(client.get("/path/invalid").body<String>())

        assertEquals(400, missing["code"].asInt())
        assertEquals("请求参数 projectId 不能为空", missing["msg"].asString())
        assertEquals(400, invalidQuery["code"].asInt())
        assertEquals("请求参数 projectId 格式错误", invalidQuery["msg"].asString())
        assertEquals(400, invalidPath["code"].asInt())
        assertEquals("请求参数 id 格式错误", invalidPath["msg"].asString())
    }
}

private data class ExampleFile(
    val id: Long,
    val name: String,
)

data class ExampleInput(
    val value: String,
)
