package site.addzero.studio.scada

import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.studio.scada.controller.ScadaController
import site.addzero.studio.scada.internal.ScadaDeviceGateway
import site.addzero.studio.scada.internal.ScadaRuntime
import site.addzero.studio.server.StudioFeature
import site.addzero.studio.server.StudioFeatureContext
import site.addzero.studio.server.StudioFeatureContribution

@Module
@Configuration
@ComponentScan("site.addzero.studio.scada")
class ScadaKoinModule

/** 将 SCADA 画面、流程与实时运行时装配为可选 Studio 功能。 */
@Single
class ScadaFeature(
    private val deviceGateway: ScadaDeviceGateway? = null,
) : StudioFeature {
    override fun contribute(context: StudioFeatureContext): StudioFeatureContribution {
        val runtime = ScadaRuntime(deviceGateway)
        val controller = ScadaController(context.dataSource, context.schema, runtime)
        val migration = ScadaSchemaMigration(context.dataSource, context.classLoader, context.schema)
        return StudioFeatureContribution(
            rootControllers = listOf(controller),
            consoleApiControllers = listOf(controller),
            schemaMigrations = listOf(migration),
        )
    }
}
