package site.addzero.starter.curllog

import tools.jackson.databind.ObjectMapper
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.request.receive
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.BusinessException
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.web.WebConfigSpi
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class CurlLogStarterTest {
    @Test
    fun `反序列化失败时生成脱敏 curl 且保留原始响应处理`() = testApplication {
        val sink = RecordingCurlLogSink(1)
        application {
            installCurlLog(TestCurlLogConfig(), sink)
            routing {
                post("/fail") {
                    call.receive<FailingRequest>()
                }
            }
        }

        val response = client.post("/fail?token=query-secret") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("""{"password":"body-secret"}""")
        }

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(sink.await())
        val event = sink.events.single()
        assertTrue(event.curlCommand.contains("token="))
        assertTrue(event.curlCommand.contains("\"password\":\"***\""))
        assertFalse(event.curlCommand.contains("query-secret"))
        assertFalse(event.curlCommand.contains("body-secret"))
    }

    @Test
    fun `配置中的业务错误码不会发送通知`() = testApplication {
        val sink = RecordingCurlLogSink(0)
        application {
            installCurlLog(TestCurlLogConfig(ignoredErrorCodes = setOf(401)), sink)
            routing {
                post("/unauthorized") {
                    throw BusinessException(401, "未登录")
                }
            }
        }

        val response = client.post("/unauthorized")

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(sink.events.isEmpty())
    }

    @Test
    fun `请求体超过捕获上限时下游仍能读取但 curl 省略残缺正文`() = testApplication {
        val sink = RecordingCurlLogSink(1)
        application {
            installCurlLog(TestCurlLogConfig(maxBodyBytes = 32), sink)
            routing {
                post("/large") {
                    val request = call.receive<FailingRequest>()
                    throw IllegalStateException(request.name)
                }
            }
        }

        val response = client.post("/large") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("""{"name":"${"x".repeat(80)}","password":"secret"}""")
        }

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(sink.await())
        val event = sink.events.single()
        assertTrue(event.requestBodyTruncated)
        assertFalse(event.curlCommand.contains("--data-raw"))
    }

    private fun Application.installCurlLog(
        config: CurlLogConfigSpi,
        sink: CurlLogNotificationSink,
    ) {
        configurePlatformWeb()
        val objectMapper = platformObjectMapper()
        val starter = CurlLogStarter(
            config = config,
            webConfig = object : WebConfigSpi {
                override val applicationName: String = "application"
            },
            renderer = CurlCommandRenderer(objectMapper, config),
            exceptionFilter = DefaultCurlLogExceptionFilter(config),
            notificationSinks = listOf(sink),
        )
        starter.install(this)
    }

    private data class FailingRequest(
        val name: String,
        val password: String,
    )

    private class RecordingCurlLogSink(expectedEvents: Int) : CurlLogNotificationSink {
        private val received = CountDownLatch(expectedEvents)
        val events = CopyOnWriteArrayList<CurlLogEvent>()

        override suspend fun notify(event: CurlLogEvent) {
            events += event
            received.countDown()
        }

        fun await(): Boolean = received.await(5, TimeUnit.SECONDS)
    }
}
