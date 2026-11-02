package site.addzero.iot.runtime

import site.addzero.iot.device.ObservationSource

data class PropertySample(
    val propertyId: String,
    val key: String,
    val value: Any?,
    val rawValue: Any?,
    val quality: String,
    val sourceTimeMillis: Long? = null,
    val error: String? = null,
)

data class ActionStepResult(val index: Int, val state: String, val error: String? = null)
data class ActionResult(val state: String, val outputs: List<Any?> = emptyList(), val steps: List<ActionStepResult> = emptyList())
data class ThingEvent(val key: String, val data: Any?, val source: ObservationSource, val sourceTimeMillis: Long? = null)
