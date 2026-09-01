package site.addzero.starter.curllog

import tools.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.web.platformObjectMapper
import java.nio.charset.StandardCharsets

class CurlCommandRendererTest {
    @Test
    fun `生成 curl 时递归脱敏并使用安全 shell 引号`() {
        val renderer = renderer(TestCurlLogConfig())
        val body = """{"name":"设备'${'$'}HOME`touch /tmp/x`","device":{"apiKey":"body-secret"},"token":"token-value"}"""
        val request = request(
            queryParameters = listOf(
                "status" to listOf("offline"),
                "access_token" to listOf("query-secret"),
            ),
            headers = listOf(
                "Authorization" to "Bearer header-secret",
                "Content-Type" to "application/json",
                "X-Access-Token" to "access-secret",
            ),
            body = body.toByteArray(),
        )

        val command = renderer.render(request).command

        assertTrue(command.startsWith("curl --request 'POST'"))
        assertTrue(command.contains("'Authorization: ***'"))
        assertTrue(command.contains("'X-Access-Token: ***'"))
        assertTrue(command.contains("access_token="))
        assertTrue(command.contains("\"apiKey\":\"***\""))
        assertTrue(command.contains("\"token\":\"***\""))
        assertTrue(command.contains("'\"'\"'"))
        assertFalse(command.contains("header-secret"))
        assertFalse(command.contains("query-secret"))
        assertFalse(command.contains("body-secret"))
        assertFalse(command.contains("token-value"))
    }

    @Test
    fun `显式开启后保留 Authorization 以便重放`() {
        val renderer = renderer(TestCurlLogConfig(includeAuthorization = true))
        val request = request(headers = listOf("Authorization" to "Bearer reproducible-token"))

        val command = renderer.render(request).command

        assertTrue(command.contains("'Authorization: Bearer reproducible-token'"))
    }

    @Test
    fun `无效 JSON 仍脱敏敏感字段`() {
        val renderer = renderer(TestCurlLogConfig())
        val request = request(body = """{"token":"secret-token","name":BROKEN""".toByteArray())

        val command = renderer.render(request).command

        assertTrue(command.contains("\"token\":\"***\""))
        assertFalse(command.contains("secret-token"))
    }

    @Test
    fun `应用配置密钥对象整体脱敏`() {
        val renderer = renderer(TestCurlLogConfig())
        val plainPassword = "application-admin-password"
        val body = """{"secretValues":{"COMMON:app.admin.passwordHash":"$plainPassword"}}"""

        val command = renderer.render(request(body = body.toByteArray())).command

        assertTrue(command.contains("\"secretValues\":\"***\""))
        assertFalse(command.contains(plainPassword))
        assertFalse(command.contains("COMMON:app.admin.passwordHash"))
    }

    @Test
    fun `无效应用配置 JSON 不保留密钥对象残片`() {
        val renderer = renderer(TestCurlLogConfig())
        val plainPassword = "application-admin-password"
        val body = """{"secretValues":{"COMMON:app.admin.passwordHash":"$plainPassword","broken":BROKEN"""

        val command = renderer.render(request(body = body.toByteArray())).command

        assertTrue(command.contains("\"secretValues\":\"***\""))
        assertFalse(command.contains(plainPassword))
        assertFalse(command.contains("COMMON:app.admin.passwordHash"))
    }

    @Test
    fun `请求体超过上限时不生成不可重放的残缺数据`() {
        val renderer = renderer(TestCurlLogConfig())
        val rendered = renderer.render(
            request(
                body = "{\"value\":\"partial".toByteArray(),
                bodyTruncated = true,
            ),
        )

        assertTrue(rendered.requestBodyTruncated)
        assertFalse(rendered.command.contains("--data-raw"))
    }

    private fun renderer(config: CurlLogConfigSpi): CurlCommandRenderer =
        CurlCommandRenderer(platformObjectMapper(), config)

    private fun request(
        queryParameters: List<Pair<String, List<String>>> = emptyList(),
        headers: List<Pair<String, String>> = listOf("Content-Type" to "application/json"),
        body: ByteArray? = null,
        bodyTruncated: Boolean = false,
    ): CurlLogRequestSnapshot = CurlLogRequestSnapshot(
        method = "POST",
        scheme = "http",
        host = "localhost",
        port = 8080,
        encodedPath = "/api/devices",
        queryParameters = queryParameters,
        headers = headers,
        body = body,
        bodyCharset = StandardCharsets.UTF_8,
        bodyTruncated = bodyTruncated,
    )
}
