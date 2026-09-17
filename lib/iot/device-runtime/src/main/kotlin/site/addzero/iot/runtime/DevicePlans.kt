package site.addzero.iot.runtime

import site.addzero.iot.model.EffectiveThing
import site.addzero.iot.model.ThingModels

class DevicePlan internal constructor(val configuration: DeviceConfiguration, val model: EffectiveThing)

object DevicePlans {
    fun compile(configuration: DeviceConfiguration): DevicePlan {
        require(configuration.deviceId.isNotBlank() && configuration.revision.isNotBlank()) { "设备标识及配置版本不能为空" }
        require(configuration.core != null || configuration.components.isNotEmpty()) { "设备尚未配置物模型" }
        val model = ThingModels.compose(configuration.core, configuration.components)
        unique(configuration.connections.map { it.id }, "连接标识")
        unique(configuration.properties.map { it.key }, "属性绑定")
        unique(configuration.properties.map { it.id }, "属性实例标识")
        unique(configuration.actions.map { it.key }, "动作绑定")
        unique(configuration.events.map { it.key }, "事件绑定")
        val connections = configuration.connections.map { it.id }.toSet()
        configuration.properties.forEach { binding ->
            val property = requireNotNull(model.properties.find { it.key == binding.key }) { "属性不存在：${binding.key}" }
            require(binding.connectionId in connections) { "属性连接不存在：${binding.key}" }
            require(binding.readAddress != null || binding.writeAddress != null) { "属性尚未绑定协议地址：${binding.key}" }
            require(binding.readAddress == null || property.readable) { "属性不可读：${binding.key}" }
            require(binding.writeAddress == null || property.writable) { "属性只读：${binding.key}" }
            require(binding.scale.isFinite() && binding.offset.isFinite() && binding.quadratic.isFinite()) { "点位二次项、倍率和偏移必须是有限数值" }
            require(binding.writeAddress == null || binding.quadratic == 0.0) { "可写属性暂不支持二次项补偿" }
            require(binding.writeAddress == null || binding.scale != 0.0) { "可写属性倍率不能为零" }
        }
        configuration.actions.forEach { action ->
            require(model.actions.any { it.key == action.key }) { "动作不存在：${action.key}" }
            require((action.methodAddress != null) != action.steps.isNotEmpty()) { "动作必须选择原生方法或步骤编排" }
            if (action.methodAddress != null) require(action.connectionId in connections && !action.objectAddress.isNullOrBlank()) { "原生动作需要连接及对象地址" }
            require(action.steps.size <= 100) { "动作步骤不能超过 100 项" }
            action.steps.forEach { step ->
                require(step.timeoutMillis in 100..60_000 && step.delayMillis in 0..60_000) { "动作步骤时间不合法" }
                if (step.kind != ActionStepKind.DELAY) {
                    val binding = requireNotNull(configuration.properties.find { it.key == step.propertyKey }) { "动作引用的属性尚未绑定：${step.propertyKey}" }
                    require(if (step.kind == ActionStepKind.WRITE) binding.writeAddress != null else binding.readAddress != null) { "动作引用的属性不支持指定操作" }
                }
            }
        }
        configuration.events.forEach { event ->
            require(model.events.any { it.key == event.key }) { "事件不存在：${event.key}" }
            require((event.subscription != null) != (event.condition != null)) { "事件必须选择原生订阅或触发条件" }
            require(event.intervalMillis in 100..86_400_000) { "事件观察周期不合法" }
            if (event.subscription != null) require(event.connectionId in connections) { "事件连接不存在" }
            event.condition?.let { condition ->
                require(configuration.properties.any { it.key == condition.propertyKey && it.readAddress != null }) { "条件引用的属性不可读" }
            }
        }
        return DevicePlan(configuration, model)
    }

    private fun unique(values: List<String>, label: String) {
        require(values.all(String::isNotBlank) && values.distinct().size == values.size) { "$label 不能为空或重复" }
    }
}
