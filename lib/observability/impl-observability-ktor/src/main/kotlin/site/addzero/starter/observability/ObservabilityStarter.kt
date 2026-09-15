package site.addzero.starter.observability

import io.ktor.http.ContentType
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStopped
import io.ktor.server.application.install
import io.ktor.server.metrics.micrometer.MicrometerMetrics
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.micrometer.prometheusmetrics.PrometheusConfig
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.platform.web.respondRaw
import site.addzero.starter.AppStarter

@Module
@Configuration
@ComponentScan("site.addzero.starter.observability")
class ObservabilityStarterKoinModule {
    @Single
    fun prometheusRegistry(): PrometheusMeterRegistry =
        PrometheusMeterRegistry(PrometheusConfig.DEFAULT)
}

@Named("observabilityStarter")
@Single
class ObservabilityStarter(
    private val prometheusRegistry: PrometheusMeterRegistry,
) : AppStarter {
    override val order: Int
        get() = 5

    override fun install(target: Application) {
        target.install(MicrometerMetrics) {
            registry = prometheusRegistry
        }
        target.routing {
            get("/actuator/health") {
                val response = mapOf("status" to "UP")
                call.respondRaw(response)
            }
            get("/actuator/prometheus") {
                val response = prometheusRegistry.scrape()
                val contentType = ContentType.parse("text/plain; version=0.0.4; charset=utf-8")
                call.respondText(text = response, contentType = contentType)
            }
        }
        target.monitor.subscribe(ApplicationStopped) {
            prometheusRegistry.close()
        }
    }
}
