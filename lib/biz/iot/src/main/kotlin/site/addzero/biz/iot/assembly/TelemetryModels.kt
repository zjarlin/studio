package site.addzero.biz.iot.assembly

import java.time.Instant
import java.util.UUID
import site.addzero.iot.runtime.PropertySample

internal data class ActiveAssembly(val owner: AssemblyOwner, val nodeId: UUID, val revision: String, val tenantId: Long?)
internal data class ConnectionCheckpoint(val id: String, val nextPollAt: Instant, val failures: Int)
data class ObservationSample(val id: String, val sampledAt: Instant, val sample: PropertySample)
data class ConnectionStatus(val connectionId: String, val state: String, val lastAttemptAt: Instant?, val lastSuccessAt: Instant?, val error: String?)
data class ObservedEvent(val id: String, val key: String, val source: String, val sourceTime: Instant?, val receivedAt: Instant, val data: Any?)

data class ObservationPage(val list: List<ObservationSample>, val total: Long)
