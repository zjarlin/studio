package site.addzero.biz.iot.simulation

import site.addzero.iot.simulation.SimulationConfiguration
import java.time.Instant

data class SimulatorConfigurationInput(val expectedRevision: String, val configuration: SimulationConfiguration)
data class SimulatorConfigurationView(val revision: String, val configuration: SimulationConfiguration?)
data class SimulatorRuntimeStatus(val id: String, val state: String, val runId: String? = null,
    val connectionString: String? = null, val values: Map<String, Any> = emptyMap())
data class SimulatorRecord(val id: String, val kind: String, val payload: Any?, val observedAt: Instant)
data class SimulatorMethodInput(val identifier: String, val arguments: List<Any?> = emptyList())
data class SimulatorEventInput(val identifier: String, val fields: Map<String, Any> = emptyMap())
