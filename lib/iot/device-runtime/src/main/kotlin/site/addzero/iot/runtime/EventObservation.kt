package site.addzero.iot.runtime

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import site.addzero.iot.device.ObservationSource
import site.addzero.iot.model.ThingModels

internal fun DeviceExecutions.observeThingEvent(key: String): Flow<ThingEvent> = flow {
    val definition = requireNotNull(plan.model.events.find { it.key == key }) { "事件不存在：$key" }
    val binding = requireNotNull(configuration.events.find { it.key == key }) { "事件尚未绑定：$key" }
    suspend fun publish(data: Any?, source: ObservationSource, time: Long?) {
        definition.outputSchema?.let { ThingModels.validateValue(it, data) }
        emit(ThingEvent(key, data, source, time))
    }
    if (binding.subscription != null) {
        session(requireNotNull(binding.connectionId)).events(binding.subscription).collect { event ->
            if (event.quality == "OK" && !event.initial) publish(event.value, event.source, event.sourceTimeMillis)
        }
    } else {
        val condition = requireNotNull(binding.condition)
        var previous: Boolean? = null
        while (currentCoroutineContext().isActive) {
            val value = read(setOf(condition.propertyKey)).single()
            if (value.quality == "OK") {
                val matches = condition.matches(value.value)
                if (previous == false && matches) publish(value.value, ObservationSource.POLLING, value.sourceTimeMillis)
                previous = matches
            } else previous = null
            delay(binding.intervalMillis)
        }
    }
}

private fun EventCondition.matches(actual: Any?): Boolean = when (operator) {
    ConditionOperator.EQUAL -> equivalent(actual, value)
    ConditionOperator.NOT_EQUAL -> !equivalent(actual, value)
    else -> {
        require(actual is Number && value is Number) { "大小比较条件仅适用于数值属性" }
        val comparison = actual.toString().toBigDecimal().compareTo(value.toString().toBigDecimal())
        when (operator) {
            ConditionOperator.GREATER -> comparison > 0
            ConditionOperator.GREATER_EQUAL -> comparison >= 0
            ConditionOperator.LESS -> comparison < 0
            ConditionOperator.LESS_EQUAL -> comparison <= 0
        }
    }
}
