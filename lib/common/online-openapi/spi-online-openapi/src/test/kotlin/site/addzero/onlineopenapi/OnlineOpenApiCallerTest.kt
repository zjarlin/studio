package site.addzero.onlineopenapi

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OnlineOpenApiCallerTest {
    private class Recorder : OnlineOpenApiGateway {
        var last: OnlineOpenApiRequest? = null
        override suspend fun send(request: OnlineOpenApiRequest): OnlineOpenApiResponse {
            last = request
            return OnlineOpenApiResponse(200, "{}")
        }
    }

    private val gateway = Recorder()
    private val caller = OnlineOpenApiCaller(gateway, ObjectMapper())

    @Test
    fun `URL 变量做编码，请求头与请求体原样替换`() = runBlocking {
        caller.call(
            apiKey = "api_alarm",
            content = mapOf(
                "method" to "POST",
                "url" to "https://example.test/devices/{{deviceId}}/points",
                "headers" to mapOf("X-Tag" to "{{tag}}"),
                "body" to "{\"label\":\"{{tag}}\"}",
            ),
            value = mapOf("deviceId" to "a b/c", "tag" to "温 度"),
            callerToken = "caller-token",
        )
        val request = gateway.last!!
        // URL 里空格与斜杠都要编码，否则会打到别的路径上。
        assertEquals("https://example.test/devices/a+b%2Fc/points", request.url)
        assertEquals("POST", request.method)
        assertEquals("温 度", request.headers["X-Tag"])
        assertEquals("{\"label\":\"温 度\"}", request.body)
        assertEquals("caller-token", request.callerToken)
    }

    @Test
    fun `缺变量直接拒绝，不静默留空`() {
        runBlocking {
            assertFailsWith<ValidationException> {
                caller.call(
                    apiKey = "api_alarm",
                    content = mapOf("method" to "GET", "url" to "https://example.test/{{missing}}"),
                )
            }
        }
    }

    @Test
    fun `没有请求体模板时按判断规则处理调用参数`() = runBlocking {
        // 无模板 + 有 value：序列化成 JSON 请求体（而不是留空或拼字符串）。
        caller.call("api_a", mapOf("method" to "POST", "url" to "https://example.test/a"), mapOf("value" to 1))
        assertEquals("{\"value\":1}", gateway.last!!.body)

        // GET/HEAD/DELETE 不带体，即使给了 value。
        caller.call("api_b", mapOf("method" to "GET", "url" to "https://example.test/b"), mapOf("value" to 1))
        assertNull(gateway.last!!.body)

        // 没有任何 value 也没有模板时同样不带体。
        caller.call("api_c", mapOf("method" to "POST", "url" to "https://example.test/c"))
        assertNull(gateway.last!!.body)
    }

    @Test
    fun `调用前先校验接口内容与标识`() {
        runBlocking {
            assertFailsWith<ValidationException> {
                caller.call("api-trend", mapOf("method" to "GET", "url" to "https://example.test/a"))
            }
            assertFailsWith<ValidationException> {
                caller.call("api_bad", mapOf("method" to "TRACE", "url" to "https://example.test/a"))
            }
            assertFailsWith<ValidationException> {
                caller.call("api_cred", mapOf("method" to "GET", "url" to "https://user@example.test/a"))
            }
            // 不允许自定义 Host 之类会改变目标语义的请求头。
            assertFailsWith<ValidationException> {
                caller.call(
                    "api_header",
                    mapOf(
                        "method" to "GET",
                        "url" to "https://example.test/a",
                        "headers" to mapOf("Host" to "evil.test"),
                    ),
                )
            }
            assertTrue(gateway.last == null)
        }
    }
}
