package site.addzero.starter.scada

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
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

    private class TestConfig(override val httpActionAllowedOrigins: Set<String>) : ScadaHostConfigSpi {
        override val variableRuntimeEnabled: Boolean = true
        override val nodeExecutable: String = "node"
        override val httpActionTimeoutMillis: Long = 10_000
    }
}
