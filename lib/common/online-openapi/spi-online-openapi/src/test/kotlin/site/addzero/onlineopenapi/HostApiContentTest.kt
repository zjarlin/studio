package site.addzero.onlineopenapi

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class HostApiContentTest {
    @Test
    fun `文件上传声明限定宿主POST表单且不接受JSON模板混用`() {
        val multipart = mapOf("transport" to "host", "method" to "POST", "url" to "/business/import", "requestType" to "multipart", "params" to "{{params}}")
        OnlineOpenApiContent.validate(multipart)
        OnlineOpenApiContent.validate(multipart + ("responseType" to "json"))
        OnlineOpenApiContent.validate(multipart + mapOf("requestType" to "json", "data" to "{{data}}"))
        for (method in listOf("GET", "PUT", "PATCH", "DELETE", "HEAD")) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(multipart + ("method" to method)) }
        }
        for (data in listOf(null, "{{data}}", emptyMap<String, String>())) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(multipart + ("data" to data)) }
        }
        assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(multipart + ("responseType" to "blob")) }
        for (requestType in listOf(null, "urlencoded", "", false)) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(multipart + ("requestType" to requestType)) }
        }
        for (requestType in listOf("json", "multipart")) {
            assertFailsWith<ValidationException> {
                OnlineOpenApiContent.validate(mapOf("method" to "POST", "url" to "https://example.test/import", "requestType" to requestType))
            }
        }
    }

    @Test
    fun `二进制下载仅允许显式宿主GET声明且不改变原JSON协议`() {
        val host = mapOf("transport" to "host", "method" to "GET", "url" to "/business/export", "params" to "{{params}}")
        OnlineOpenApiContent.validate(host + ("responseType" to "blob"))
        OnlineOpenApiContent.validate(host + ("responseType" to "json"))
        OnlineOpenApiContent.validate(host + mapOf("method" to "POST", "responseType" to "json", "data" to "{{data}}"))
        for (method in listOf("POST", "PUT", "PATCH", "DELETE", "HEAD")) {
            assertFailsWith<ValidationException> {
                OnlineOpenApiContent.validate(host + mapOf("method" to method, "responseType" to "blob"))
            }
        }
        for (responseType in listOf(null, "arraybuffer", "", true, 1)) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(host + ("responseType" to responseType)) }
        }
        for (responseType in listOf("json", "blob")) {
            assertFailsWith<ValidationException> {
                OnlineOpenApiContent.validate(mapOf("method" to "GET", "url" to "https://example.test/export", "responseType" to responseType))
            }
        }
    }

    @Test
    fun `宿主相对声明保存JSON模板并拒绝外部地址和凭据`() {
        val valid = mapOf("transport" to "host", "method" to "GET", "url" to "/iot/items/{{id}}", "params" to "{{params}}")
        OnlineOpenApiContent.validate(valid)
        OnlineOpenApiContent.validate(valid + mapOf("method" to "POST", "data" to mapOf("value" to "{{data}}")))
        for (url in listOf("https://evil.test", "//evil.test", "/a/../secret", "/%2e%2e/secret", "/a#secret", "/\\evil.test")) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(valid + ("url" to url)) }
        }
        for (extra in listOf(mapOf("headers" to emptyMap<String, String>()), mapOf("body" to "{}"), mapOf("data" to "{{data}}"), mapOf("baseURL" to "https://evil.test"))) {
            assertFailsWith<ValidationException> { OnlineOpenApiContent.validate(valid + extra) }
        }
    }

    @Test
    fun `宿主相对资产不允许绕过浏览器进入外部网关`(): Unit = runBlocking {
        val gateway = object : OnlineOpenApiGateway {
            override suspend fun send(request: OnlineOpenApiRequest): OnlineOpenApiResponse = error("不得进入外部网关")
        }
        assertFailsWith<ValidationException> {
            OnlineOpenApiCaller(gateway).call("host_read", mapOf("transport" to "host", "method" to "GET", "url" to "/items"))
        }
    }
}
