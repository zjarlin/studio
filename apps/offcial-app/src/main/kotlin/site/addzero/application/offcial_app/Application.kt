package site.addzero.application.offcial_app

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.config.ConfigLoader
import io.ktor.server.netty.EngineMain
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.KoinApplication
import org.koin.core.annotation.Module
import org.koin.core.annotation.Property
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import org.koin.ktor.plugin.Koin
import org.koin.logger.slf4jLogger
import org.koin.plugin.module.dsl.withConfiguration
import site.addzero.starter.APPLICATION_CONFIG_PROPERTY
import site.addzero.starter.AppStarter
import site.addzero.starter.installStarters
import site.addzero.starter.prepareDevelopmentPort

fun main(args: Array<String>) {
    val profile = System.getenv("KTOR_ENV")?.trim()?.ifEmpty { null } ?: "dev"
    require(profile == "dev" || profile == "prod") { "KTOR_ENV 仅支持 dev 或 prod" }
    prepareDevelopmentPort(profile, 48083)
    val configArguments = arrayOf(
        "-config=application.yaml",
        "-config=config/common.yaml",
        "-config=config/$profile/application.yaml",
    )
    EngineMain.main(configArguments + args)
}

fun Application.module() {
    val config = environment.config
    install(Koin) {
        slf4jLogger()
        properties(mapOf(APPLICATION_CONFIG_PROPERTY to config))
        withConfiguration<ApplicationGraph>()
    }
    installStarters(getKoin().getAll<AppStarter>())
}

@KoinApplication(modules = [ApplicationHostModule::class])
class ApplicationGraph

@Module
@ComponentScan("site.addzero")
class ApplicationHostModule {
    @Single
    fun applicationConfig(
        @Property(APPLICATION_CONFIG_PROPERTY) config: io.ktor.server.config.ApplicationConfig,
    ): io.ktor.server.config.ApplicationConfig = config
}
