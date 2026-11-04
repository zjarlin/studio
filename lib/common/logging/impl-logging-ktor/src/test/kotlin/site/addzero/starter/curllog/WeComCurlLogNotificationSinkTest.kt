package site.addzero.starter.curllog

import tools.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress
import java.net.http.HttpClient
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList

class WeComCurlLogNotificationSinkTest {
    @Test
    fun `超长 curl 按顺序分片且重复事件只发送一次`() = runBlocking {
        val objectMapper = ObjectMapper()
        val receivedContents = CopyOnWriteArrayList<String>()
        val server = HttpServer.create(InetSocketAddress(0), 0).apply {
            createContext("/webhook") { exchange ->
                val requestBody = exchange.requestBody.readAllBytes().toString(StandardCharsets.UTF_8)
                val content = objectMapper.readTree(requestBody)
                    .path("markdown_v2")
                    .path("content")
                    .asString()
                receivedContents += content
                val response = "{\"errcode\":0,\"errmsg\":\"ok\"}".toByteArray(StandardCharsets.UTF_8)
                exchange.sendResponseHeaders(200, response.size.toLong())
                exchange.responseBody.use { output -> output.write(response) }
            }
            start()
        }

        try {
            val config = TestCurlLogConfig(
                weCom = WeComCurlLogSettings(
                    enabled = true,
                    webhook = "http://127.0.0.1:${server.address.port}/webhook",
                    title = "接口异常",
                    maxContentBytes = 512,
                    duplicateIntervalSeconds = 60,
                ),
            )
            val sink = WeComCurlLogNotificationSink(
                config,
                objectMapper,
                CurlLogHttpClient(HttpClient.newHttpClient()),
            )
            val event = CurlLogEvent(
                applicationName = "application",
                occurredAt = Instant.parse("2026-08-08T00:00:00Z"),
                method = "PUT",
                requestUri = "/api/device",
                curlCommand = "curl --request 'PUT' --data-raw '${"设备🙂".repeat(500)}' 'http://localhost/api/device'",
                exceptionClassName = IllegalStateException::class.java.name,
                exceptionMessage = "测试异常",
                requestBodyTruncated = false,
            )

            sink.notify(event)
            val sentPartCount = receivedContents.size
            sink.notify(event)

            assertTrue(sentPartCount > 1)
            assertEquals(sentPartCount, receivedContents.size)
            receivedContents.forEach { content ->
                assertTrue(content.toByteArray(StandardCharsets.UTF_8).size <= 512)
            }
            val restoredCurl = receivedContents.joinToString(separator = "") { content ->
                val match = FENCE_PATTERN.find(content)
                val fence = requireNotNull(match).groupValues[1]
                content.substringAfter("${fence}shell\n").substringBeforeLast("\n$fence")
            }
            assertEquals(event.curlCommand, restoredCurl)
        } finally {
            server.stop(0)
        }
    }

    private companion object {
        val FENCE_PATTERN = Regex("(?m)^(`{3,})shell$")
    }
}
