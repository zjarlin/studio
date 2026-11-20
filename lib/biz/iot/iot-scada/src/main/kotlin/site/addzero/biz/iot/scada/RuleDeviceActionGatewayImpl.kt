package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.rule.engine.RuleDeviceActionGateway
import site.addzero.biz.iot.rule.engine.RuleDeviceActionInput
import site.addzero.biz.iot.rule.engine.RuleDeviceActionResult

/**
 * 规则引擎设备动作的宿主实现：委托给 [ScadaActionService.execute]。
 *
 * 设计边界（对应 N7 自动化收敛）：
 * - 规则模块不持有独立设备执行路径，所有下发都经过 SCADA 的统一写权限、设备归属、
 *   变量类型复核与受控 HTTP 策略；
 * - 高风险动作由规则引擎在调用本网关前做人工确认（RuleEngineService 已实现）；
 * - 返回 accepted 表示"指令已受理"，不等于现场动作完成——结果验证需结合设备反馈或告警恢复。
 */
@Single(binds = [RuleDeviceActionGateway::class])
class RuleDeviceActionGatewayImpl(
    private val scadaActions: ScadaActionService,
) : RuleDeviceActionGateway {
    override suspend fun execute(input: RuleDeviceActionInput): RuleDeviceActionResult {
        val type = runCatching { ScadaRuntimeActionType.valueOf(input.action.uppercase()) }
            .getOrElse { ScadaRuntimeActionType.WRITE_INPUT }
        val result = scadaActions.execute(
            ScadaRuntimeActionInput(
                type = type,
                target = input.target,
                value = input.value,
            ),
        )
        return RuleDeviceActionResult(
            accepted = result.status.equals("COMPLETED", ignoreCase = true) ||
                result.status.equals("ACCEPTED", ignoreCase = true),
            message = "设备动作已受理（status=${result.status}）；现场结果以设备反馈为准",
        )
    }
}
