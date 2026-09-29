package site.addzero.starter.iot

import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.iot.simulation.DeviceSimulator
import site.addzero.iot.simulation.DeviceSimulators
import site.addzero.iot.simulation.SimulatorRuntimeOptions

@Module
@Configuration
@ComponentScan("site.addzero.starter.iot")
class IotKtorModule {
    @Single(binds = [DeviceSimulator::class])
    fun deviceSimulator(config: IotRuntimeConfigSpi): DeviceSimulator = DeviceSimulators.create(
        SimulatorRuntimeOptions(serialBridgeExecutable = config.simulatorSerialBridgeExecutable),
    )
}
