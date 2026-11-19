package site.addzero.biz.iot.alarm

/**
 * 告警实时推送事件。
 *
 * 规则引擎与画面变量运行时会写 `iot_fault_alarm`，写完后通过 [IotAlarmEventPublisher]
 * 把同一条告警广播给 WebSocket 订阅者。这里只放与传输无关的字段，
 * 具体帧格式由宿主实现（本仓为 `impl-iot-alert-ktor` 的 app-event 帧）。
 */
data class IotAlarmEvent(
    val id: Long,
    val tenantId: Long?,
    val eventType: String,
    val alarmLevel: String?,
    val alarmStatus: String,
    val alarmType: String?,
    val triggerSource: String,
    val ruleCode: String? = null,
    val ruleName: String? = null,
    val deviceId: Long? = null,
    val metricCode: String? = null,
    val metricName: String? = null,
    val metricValue: String? = null,
    val thresholdValue: String? = null,
    val alarmContent: String? = null,
    val alarmTime: String? = null,
    val processStatus: String? = null,
    /**
     * 跨节点补发序号，来自告警 outbox 表。0 表示没有可靠来源（如进程内测试事件），
     * WebSocket 只用它做「已发过的不重发」判断，不参与业务语义。
     */
    val sequence: Long = 0L,
) {
    companion object {
        const val CREATED = "iot.fault-alarm.created"
        const val UPDATED = "iot.fault-alarm.updated"
        const val RECOVERED = "iot.fault-alarm.recovered"
    }
}

/**
 * 告警事件发布端口。
 *
 * `iot-rule` / `iot-scada` 只依赖这个接口，不认识 Ktor 或 WebSocket；
 * 宿主未装配实现时按空实现处理（发布即丢弃），不影响告警落库。
 */
fun interface IotAlarmEventPublisher {
    fun publish(event: IotAlarmEvent)
}
