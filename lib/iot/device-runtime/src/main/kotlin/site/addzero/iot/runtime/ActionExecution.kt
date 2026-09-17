package site.addzero.iot.runtime

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import site.addzero.iot.device.DeviceInvocation
import site.addzero.iot.model.ThingModels

internal suspend fun DeviceExecutions.executeAction(key: String, input: Any?): ActionResult {
    val definition = requireNotNull(plan.model.actions.find { it.key == key }) { "动作不存在：$key" }
    definition.inputSchema?.let { ThingModels.validateValue(it, input) }
    val binding = requireNotNull(configuration.actions.find { it.key == key }) { "动作尚未绑定：$key" }
    if (binding.methodAddress != null) {
        val arguments = when (input) {
            null -> emptyList()
            is Map<*, *> -> {
                require(binding.argumentKeys.toSet() == input.keys) { "原生动作必须配置完整参数顺序" }
                binding.argumentKeys.map { input[it] }
            }
            else -> listOf(input)
        }
        return try {
            val response = session(requireNotNull(binding.connectionId)).invoke(
                DeviceInvocation(requireNotNull(binding.objectAddress), binding.methodAddress, arguments),
            )
            if (response.quality != "OK") ActionResult("FAILED", steps = listOf(ActionStepResult(0, "FAILED", response.quality))) else {
                definition.outputSchema?.let { ThingModels.validateValue(it, response.outputs.singleOrNull() ?: response.outputs) }
                ActionResult("SUCCEEDED", response.outputs)
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            ActionResult("UNKNOWN", steps = listOf(ActionStepResult(0, "UNKNOWN", "原生动作结果未确认（${error.javaClass.simpleName}）")))
        }
    }
    val prepared = binding.steps.map { step ->
        val value = if (step.inputKey != null) {
            require(input is Map<*, *> && input.containsKey(step.inputKey)) { "动作缺少参数：${step.inputKey}" }
            input[step.inputKey]
        } else step.value
        if (step.kind == ActionStepKind.WRITE) validateWrite(requireNotNull(step.propertyKey), requireNotNull(value) { "写入值不能为空" })
        step to value
    }
    val results = mutableListOf<ActionStepResult>()
    val unconfirmed = mutableSetOf<String>()
    for ((index, preparedStep) in prepared.withIndex()) {
        val (step, value) = preparedStep
        val result = try {
            when (step.kind) {
                ActionStepKind.WRITE -> {
                    val response = write(requireNotNull(step.propertyKey), requireNotNull(value))
                    if (response.state == "PUBLISHED") unconfirmed.add(requireNotNull(step.propertyKey))
                    ActionStepResult(index, response.state, response.error)
                }
                ActionStepKind.DELAY -> { delay(step.delayMillis); ActionStepResult(index, "SUCCEEDED") }
                ActionStepKind.WAIT -> {
                    val received = withTimeoutOrNull(step.timeoutMillis) {
                        while (true) {
                            val sample = read(setOf(requireNotNull(step.propertyKey))).single()
                            if (sample.quality == "OK" && equivalent(sample.value, value)) break
                            delay(100)
                        }
                        true
                    } ?: false
                    if (received) unconfirmed.remove(step.propertyKey)
                    ActionStepResult(index, if (received) "SUCCEEDED" else "TIMED_OUT", if (received) null else "等待反馈超时")
                }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            ActionStepResult(index, if (step.kind == ActionStepKind.WRITE) "UNKNOWN" else "FAILED", "步骤未完成（${error.javaClass.simpleName}）")
        }
        results += result
        if (result.state !in setOf("SUCCEEDED", "PUBLISHED")) return ActionResult(result.state, steps = results)
    }
    return ActionResult(if (unconfirmed.isEmpty()) "SUCCEEDED" else "PUBLISHED", steps = results)
}

internal fun equivalent(left: Any?, right: Any?): Boolean = if (left is Number && right is Number) left.toString().toBigDecimal().compareTo(right.toString().toBigDecimal()) == 0 else left == right
