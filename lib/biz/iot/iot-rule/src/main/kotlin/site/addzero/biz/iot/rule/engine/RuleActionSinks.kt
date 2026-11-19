package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.jsonParameter
import java.sql.Timestamp
import java.time.Instant
import java.time.ZoneOffset

/**
 * 非告警类规则动作的持久化出口。
 *
 * 规则引擎只负责把动作变成一条明确的待办记录，不直接依赖站内消息或工单系统的表结构；
 * 宿主按租户消费这些记录并写回 state，这样规则模块可独立演进。
 */
interface RuleActionSink {
    fun recordNotification(input: RuleNotificationInput): Long
    fun createWorkOrder(input: RuleWorkOrderInput): Long
}

data class RuleNotificationInput(
    val tenantId: Long?,
    val ruleCode: String,
    val episodeId: String?,
    val actionId: String,
    val kind: String,
    val recipient: String?,
    val message: String,
)

data class RuleWorkOrderInput(
    val tenantId: Long?,
    val ruleCode: String,
    val episodeId: String?,
    val actionId: String,
    val deviceId: Long?,
    val title: String,
    val description: String?,
    val priority: String?,
)

/**
 * 设备动作的宿主边界。
 *
 * 实现方**必须**委托给 `ScadaActionService.execute`：那里统一做写权限、设备归属、
 * 变量类型复核与受控 HTTP 策略。规则模块不持有独立的设备执行路径。
 * 未装配实现时动作返回 NOT_CONFIGURED，绝不静默直连设备。
 */
interface RuleDeviceActionGateway {
    suspend fun execute(input: RuleDeviceActionInput): RuleDeviceActionResult
}

data class RuleDeviceActionInput(
    val target: String?,
    val action: String,
    val value: Any?,
    val highRisk: Boolean,
    val confirmed: Boolean,
)

data class RuleDeviceActionResult(val accepted: Boolean, val message: String)

@Single(binds = [RuleActionSink::class])
class JdbcRuleActionSink(private val database: AssemblyDatabase) : RuleActionSink {
    override fun recordNotification(input: RuleNotificationInput): Long = database.transaction { connection ->
        connection.prepareStatement(
            """INSERT INTO iot_rule_notification(tenant_id,rule_code,episode_id,action_id,kind,recipient,message,state,created_at)
               VALUES (?,?,?,?,?,${connection.jsonParameter},?,'PENDING',?) RETURNING id""",
        ).use { statement ->
            statement.setObject(1, input.tenantId)
            statement.setString(2, input.ruleCode)
            statement.setString(3, input.episodeId)
            statement.setString(4, input.actionId)
            statement.setString(5, input.kind)
            statement.setString(6, input.recipient)
            statement.setString(7, input.message)
            statement.bindTime(8, Instant.now())
            statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
        }
    }

    override fun createWorkOrder(input: RuleWorkOrderInput): Long = database.transaction { connection ->
        connection.prepareStatement(
            """INSERT INTO iot_rule_work_order(tenant_id,rule_code,episode_id,action_id,device_id,title,description,priority,state,created_at)
               VALUES (?,?,?,?,?,?,?,?,'OPEN',?) RETURNING id""",
        ).use { statement ->
            statement.setObject(1, input.tenantId)
            statement.setString(2, input.ruleCode)
            statement.setString(3, input.episodeId)
            statement.setString(4, input.actionId)
            statement.setObject(5, input.deviceId)
            statement.setString(6, input.title)
            statement.setString(7, input.description)
            statement.setString(8, input.priority)
            statement.bindTime(9, Instant.now())
            statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
        }
    }
}

private fun java.sql.PreparedStatement.bindTime(index: Int, time: Instant) {
    if (connection.metaData.databaseProductName == "SQLite") {
        setTimestamp(index, Timestamp.from(time))
    } else {
        setObject(index, time.atOffset(ZoneOffset.UTC))
    }
}
