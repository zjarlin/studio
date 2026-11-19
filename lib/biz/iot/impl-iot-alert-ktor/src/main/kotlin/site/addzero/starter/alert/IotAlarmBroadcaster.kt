package site.addzero.starter.alert

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.biz.iot.alarm.IotAlarmEventPublisher

/**
 * 告警事件发布端口的宿主实现。
 *
 * 业务库（规则引擎、画面变量运行时）只依赖 [IotAlarmEventPublisher]；
 * 这里先把事件写入跨节点可靠的 outbox，再转成热流供本节点 WebSocket 低延迟推送。
 * 没有订阅者时热流事件丢弃没关系——补发端会从 outbox 按游标读取。
 */
@Single(binds = [IotAlarmEventPublisher::class])
class IotAlarmBroadcaster(
    private val outbox: AlarmOutboxStore? = null,
) : IotAlarmEventPublisher {
    private val mutableEvents = MutableSharedFlow<IotAlarmEvent>(
        replay = 0,
        extraBufferCapacity = 256,
    )

    override fun publish(event: IotAlarmEvent) {
        val sequence = outbox?.append(event) ?: 0L
        mutableEvents.tryEmit(if (sequence > 0L) event.copy(sequence = sequence) else event)
    }

    val events: SharedFlow<IotAlarmEvent> = mutableEvents.asSharedFlow()
}
