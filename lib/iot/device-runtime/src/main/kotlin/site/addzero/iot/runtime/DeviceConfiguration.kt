package site.addzero.iot.runtime

import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceEventSubscription
import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingDefinition

data class ConfiguredConnection(val id: String, val connection: DeviceConnection, val enabled: Boolean = true)

data class PropertyBinding(
    val id: String,
    val key: String,
    val connectionId: String,
    val readAddress: String? = null,
    val writeAddress: String? = null,
    val scale: Double = 1.0,
    val offset: Double = 0.0,
    val quadratic: Double = 0.0,
)

data class ActionBinding(
    val key: String,
    val connectionId: String? = null,
    val objectAddress: String? = null,
    val methodAddress: String? = null,
    val argumentKeys: List<String> = emptyList(),
    val steps: List<ActionStep> = emptyList(),
)

enum class ActionStepKind { WRITE, WAIT, DELAY }
data class ActionStep(
    val kind: ActionStepKind,
    val propertyKey: String? = null,
    val value: Any? = null,
    val inputKey: String? = null,
    val timeoutMillis: Long = 5000,
    val delayMillis: Long = 0,
)

enum class ConditionOperator { EQUAL, NOT_EQUAL, GREATER, GREATER_EQUAL, LESS, LESS_EQUAL }
data class EventCondition(val propertyKey: String, val operator: ConditionOperator, val value: Any)
data class EventBinding(
    val key: String,
    val connectionId: String? = null,
    val subscription: DeviceEventSubscription? = null,
    val condition: EventCondition? = null,
    val intervalMillis: Long = 1000,
)

data class DeviceConfiguration(
    val deviceId: String,
    val revision: String,
    val core: ThingDefinition?,
    val components: List<ThingComponent> = emptyList(),
    val connections: List<ConfiguredConnection> = emptyList(),
    val properties: List<PropertyBinding> = emptyList(),
    val actions: List<ActionBinding> = emptyList(),
    val events: List<EventBinding> = emptyList(),
)
