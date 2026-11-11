package site.addzero.starter.scada

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.scada.ScadaHttpRequest
import site.addzero.platform.core.ValidationException
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class IotScadaHttpActionGatewayTest {
    @Test
    fun `HTTP 动作默认关闭且只允许精确 origin`() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        try {
            var received = ""
            var acceptedRequests = 0
            server.createContext("/accepted") { exchange ->
                acceptedRequests++
                received = exchange.requestBody.readAllBytes().toString(StandardCharsets.UTF_8)
                exchange.sendResponseHeaders(204, -1)
                exchange.close()
            }
            server.createContext("/redirect") { exchange ->
                exchange.responseHeaders.add("Location", "/accepted")
                exchange.sendResponseHeaders(302, -1)
                exchange.close()
            }
            server.start()
            val origin = "http://127.0.0.1:${server.address.port}"

            assertFailsWith<ValidationException> {
                runBlocking { IotScadaHttpActionGateway(TestConfig(emptySet())).post("$origin/accepted", "{}") }
            }

            val gateway = IotScadaHttpActionGateway(TestConfig(setOf(origin)))
            val response = runBlocking { gateway.post("$origin/accepted?source=scada", "{\"value\":42}") }
            assertEquals(204, response.status)
            assertEquals("{\"value\":42}", received)

            assertFailsWith<ValidationException> {
                runBlocking { gateway.post("http://127.0.0.1:${server.address.port + 1}/accepted", "{}") }
            }
            assertFailsWith<ValidationException> {
                runBlocking { gateway.post("http://user@127.0.0.1:${server.address.port}/accepted", "{}") }
            }
            assertFailsWith<ValidationException> {
                runBlocking { gateway.post("$origin/redirect", "{}") }
            }
            assertEquals(1, acceptedRequests)
            assertEquals("{\"value\":42}", received)
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun `本站 origin 放行并注入调用者令牌，外部地址仍走白名单`() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        try {
            var authorization: String? = null
            server.createContext("/latest") { exchange ->
                authorization = exchange.requestHeaders.getFirst("Authorization")
                val payload = "{}".toByteArray(StandardCharsets.UTF_8)
                exchange.sendResponseHeaders(200, payload.size.toLong())
                exchange.responseBody.use { it.write(payload) }
            }
            server.start()
            val origin = "http://127.0.0.1:${server.address.port}"

            // 本站地址即使不在白名单里也可达，并带上当前调用者令牌。
            val sameOrigin = IotScadaHttpActionGateway(TestConfig(emptySet(), origin))
            val response = runBlocking {
                sameOrigin.send(
                    ScadaHttpRequest("GET", "$origin/latest?id=1", callerToken = "caller-token"),
                )
            }
            assertEquals(200, response.status)
            assertEquals("Bearer caller-token", authorization)

            // 配置了本站地址也不等于放行任意地址：其它 origin 依旧要求白名单。
            authorization = null
            val other = IotScadaHttpActionGateway(TestConfig(emptySet(), "http://127.0.0.1:9"))
            assertFailsWith<ValidationException> {
                runBlocking {
                    other.send(ScadaHttpRequest("GET", "$origin/latest", callerToken = "caller-token"))
                }
            }
            assertEquals(null, authorization)

            // 白名单地址不会收到调用者令牌，避免凭据外泄。
            val whitelisted = IotScadaHttpActionGateway(TestConfig(setOf(origin), null))
            runBlocking { whitelisted.send(ScadaHttpRequest("GET", "$origin/latest", callerToken = "caller-token")) }
            assertEquals(null, authorization)
        } finally {
            server.stop(0)
        }
    }

    private class TestConfig(
        override val httpActionAllowedOrigins: Set<String>,
        override val publicBaseUrl: String? = null,
    ) : ScadaHostConfigSpi {
        override val variableRuntimeEnabled: Boolean = true
        override val nodeExecutable: String = "node"
        override val httpActionTimeoutMillis: Long = 10_000
    }
}
