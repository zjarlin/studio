package site.addzero.starter.observability

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.testing.testApplication
import io.micrometer.prometheusmetrics.PrometheusConfig
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.web.configurePlatformWeb

class ObservabilityStarterTest {
    @Test
    fun `暴露健康检查和 Prometheus 文本指标`() = testApplication {
        application {
            val registry = PrometheusMeterRegistry(PrometheusConfig.DEFAULT)
            registry.counter("observability_test_requests").increment()
            configurePlatformWeb()
            ObservabilityStarter(registry).install(this)
        }

        val health = client.get("/actuator/health")
        val metrics = client.get("/actuator/prometheus")

        assertEquals(HttpStatusCode.OK, health.status)
        assertEquals("{\"status\":\"UP\"}", health.bodyAsText())
        assertEquals(HttpStatusCode.OK, metrics.status)
        assertEquals("text", metrics.contentType()?.contentType)
        assertEquals("plain", metrics.contentType()?.contentSubtype)
        assertEquals("0.0.4", metrics.contentType()?.parameters?.firstOrNull { parameter -> parameter.name == "version" }?.value)
        assertTrue(metrics.bodyAsText().contains("observability_test_requests_total"))
    }
}
