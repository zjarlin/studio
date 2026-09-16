package site.addzero.application.simulation

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import site.addzero.iot.simulation.DeviceSimulator
import site.addzero.iot.simulation.DeviceSimulators
import site.addzero.iot.simulation.SimulatorRuntimeOptions

@Single
class SimulationEngine(config: ApplicationConfig) : DeviceSimulator by DeviceSimulators.create(
    SimulatorRuntimeOptions(executable = config.propertyOrNull("app.simulator.python")?.getString() ?: "python3"),
)
