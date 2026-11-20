package site.addzero.starter.alert

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.biz.iot.alarm.IotAlarmEventPublisher
import site.addzero.biz.iot.alarm.notify.NotifyEvent
import site.addzero.biz.iot.alarm.notify.NotificationDispatcher

/**
 * 告警事件发布端口的宿主实现。
 *
 * 业务库（规则引擎、画面变量运行时）只依赖 [IotAlarmEventPublisher]；
 * 这里先把事件写入跨节点可靠的 outbox，再转成热流供本节点 WebSocket 低延迟推送。
 * 没有订阅者时热流事件丢弃没关系——补发端会从 outbox 按游标读取。
 * 告警创建/升级事件同时触发通知策略投递（通知层自身做静默/抑制与回执）。
 */
@Single(binds = [IotAlarmEventPublisher::class])
class IotAlarmBroadcaster(
    private val outbox: AlarmOutboxStore? = null,
    private val dispatcher: NotificationDispatcher? = null,
) : IotAlarmEventPublisher {
    private val mutableEvents = MutableSharedFlow<IotAlarmEvent>(
        replay = 0,
        extraBufferCapacity = 256,
    )

    override fun publish(event: IotAlarmEvent) {
        val sequence = outbox?.append(event) ?: 0L
        mutableEvents.tryEmit(if (sequence > 0L) event.copy(sequence = sequence) else event)
        if (event.eventType == IotAlarmEvent.CREATED || event.eventType == IotAlarmEvent.UPDATED) {
            dispatchNotification(event)
        }
    }

    /** 把告警事件转换为通知层事件；通知失败不影响告警实时推送。 */
    private fun dispatchNotification(event: IotAlarmEvent) {
        val dispatcher = dispatcher ?: return
        val level = event.alarmLevel?.toIntOrNull() ?: event.alarmLevel?.let(::levelFromName) ?: 1
        val labels = buildMap {
            event.deviceId?.let { put("deviceId", it.toString()) }
            event.ruleCode?.let { put("ruleCode", it) }
            event.metricCode?.let { put("metricCode", it) }
            put("alarmLevel", level.toString())
            put("triggerSource", event.triggerSource)
        }
        val variables = buildMap<String, Any?> {
            put("deviceName", event.deviceId?.toString().orEmpty())
            put("metricName", event.metricName.orEmpty())
            put("metricValue", event.metricValue.orEmpty())
            put("alarmContent", event.alarmContent.orEmpty())
            put("ruleName", event.ruleName.orEmpty())
        }
        runCatching {
            dispatcher.dispatch(
                NotifyEvent(
                    eventId = event.id.toString(),
                    tenantId = event.tenantId,
                    level = level,
                    labels = labels,
                    variables = variables,
                ),
            )
        }.onFailure { /* 通知投递异常不影响告警主链路；失败已在投递回执中留痕 */ }
    }

    private fun levelFromName(name: String): Int = when (name.uppercase()) {
        "ERROR", "SERIOUS", "CRITICAL" -> 5
        "WARN", "WARNING" -> 3
        else -> 1
    }

    val events: SharedFlow<IotAlarmEvent> = mutableEvents.asSharedFlow()
}
