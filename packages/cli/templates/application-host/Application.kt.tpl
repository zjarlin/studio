package {{PACKAGE_NAME}}

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.config.ApplicationConfig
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

// 沿用应用编译器的宿主装配，认证、迁移和业务路由均由现有 starter 提供。
fun main(args: Array<String>) {
    val profile = System.getenv("KTOR_ENV")?.trim()?.ifEmpty { null } ?: "dev"
    require(profile == "dev" || profile == "prod") { "KTOR_ENV 仅支持 dev 或 prod" }
    prepareDevelopmentPort(profile, 48080)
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

// 平台库与应用伴生库分别使用这两个根包，统一由 Koin 编译插件发现。
@Module
@ComponentScan("site.addzero", "application")
class ApplicationHostModule {
    @Single
    fun applicationConfig(
        @Property(APPLICATION_CONFIG_PROPERTY) config: ApplicationConfig,
    ): ApplicationConfig = config
}
