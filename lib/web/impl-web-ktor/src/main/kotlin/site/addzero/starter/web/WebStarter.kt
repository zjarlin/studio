package site.addzero.starter.web

import tools.jackson.databind.ObjectMapper
import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.RequestCallContextProvider
import io.ktor.server.response.respond
import site.addzero.starter.AppStarter
import site.addzero.starter.observability.ObservabilityStarter

@Module
@Configuration
@ComponentScan("site.addzero.starter.web")
class WebStarterKoinModule {
    @Single
    fun objectMapper(): ObjectMapper = platformObjectMapper()
}

interface WebConfigSpi {
    val applicationName: String
}

@Single
class ApplicationConfigWebConfigSpi(
    private val config: ApplicationConfig,
) : WebConfigSpi {
    override val applicationName: String
        get() = config.propertyOrNull("app.name")?.getString()?.trim()?.takeIf(String::isNotEmpty)
            ?: "application"
}

@Named("webStarter")
@Single
class WebStarter(
    private val config: WebConfigSpi,
    private val prometheusRegistry: PrometheusMeterRegistry,
    private val callContextProvider: RequestCallContextProvider,
) : AppStarter {
    override val order: Int
        get() = 0

    override val dependsOn = setOf(ObservabilityStarter::class)

    override fun install(target: Application) {
        target.configurePlatformWeb(prometheusRegistry, callContextProvider = callContextProvider)
        target.routing {
            get("/") {
                val response = mapOf("name" to config.applicationName, "framework" to "ktor")
                call.respond(response)
            }
        }
    }
}
