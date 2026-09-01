package site.addzero.starter.openapi

import io.ktor.server.application.Application
import io.ktor.server.routing.routing
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.lowcode.resolveLowcodeContracts
import site.addzero.starter.AppStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.WebStarter
import site.addzero.starter.web.installApiControllers

@Module
@Configuration
@ComponentScan("site.addzero.starter.openapi")
class OpenApiStarterKoinModule

@Named("openApiStarter")
@Single
class OpenApiStarter(
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 40

    override val dependsOn = setOf(WebStarter::class)

    override fun install(target: Application) {
        val lowcodeContracts = target.getKoin()
            .resolveLowcodeContracts()
        target.routing {
            installApiControllers(apiRoutingConfig.prefix) {
                installOpenApiController(
                    lowcodeContracts = lowcodeContracts,
                    apiPrefix = apiRoutingConfig.prefix,
                )
            }
        }
    }
}
