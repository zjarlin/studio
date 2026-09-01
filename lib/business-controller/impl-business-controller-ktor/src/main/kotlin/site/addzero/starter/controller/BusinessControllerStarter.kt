package site.addzero.starter.controller

import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.routing
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.core.Koin
import org.koin.ktor.ext.getKoin
import site.addzero.platform.plugin.resolveEnabledPluginOrder
import site.addzero.platform.lowcode.CrudController
import site.addzero.platform.lowcode.installLowcodeControllers
import site.addzero.platform.web.Controller
import site.addzero.platform.web.DevelopmentController
import site.addzero.platform.web.mergeControllers
import site.addzero.starter.AppStarter
import site.addzero.starter.security.SecurityStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.installApiControllers

@Module
@Configuration
@ComponentScan("site.addzero.starter.controller")
class BusinessControllerStarterKoinModule

interface BusinessControllerConfigSpi {
    val databaseEnabled: Boolean
    val lowcodeStudioEnabled: Boolean
    val developmentMode: Boolean
}

@Single
class ApplicationConfigBusinessControllerConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : BusinessControllerConfigSpi {
    override val databaseEnabled: Boolean
        get() = databaseConfig.enabled

    override val lowcodeStudioEnabled: Boolean
        get() = config.boolean("app.lowcodeStudio.enabled", false)

    override val developmentMode: Boolean
        get() = config.valueOrNull("app.profile.active") == "dev"

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }
}

@Named("businessControllerStarter")
@Single
class BusinessControllerStarter(
    private val config: BusinessControllerConfigSpi,
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 90

    override val dependsOn = setOf(
        SecurityStarter::class,
        DatabaseStarter::class,
    )

    override val enabled: Boolean
        get() = config.databaseEnabled

    override fun install(target: Application) {
        val koin = target.getKoin()
        val controllers = koin.resolveControllers()
        target.routing {
            installApiControllers(apiRoutingConfig.prefix) {
                controllers
                    .filter { controller ->
                        config.lowcodeStudioEnabled || controller !is DevelopmentController
                    }
                    .resolveEnabledPluginOrder()
                    .forEach { controller ->
                        if (controller is DevelopmentController && config.developmentMode) {
                            controller.installForDevelopment(this)
                        } else {
                            controller.install(this)
                        }
                    }
                installLowcodeControllers(koin)
            }
        }
    }
}

internal fun Koin.resolveControllers(): List<Controller> {
    val controllers = getAll<Controller>()
    val crudControllers = getAll<CrudController<*>>()
    val developmentControllers = getAll<DevelopmentController>()
    return mergeResolvedControllers(controllers, crudControllers, developmentControllers)
}

internal fun mergeResolvedControllers(
    controllers: List<Controller>,
    crudControllers: List<CrudController<*>>,
    developmentControllers: List<DevelopmentController>,
): List<Controller> =
    mergeControllers(controllers + crudControllers, developmentControllers)
