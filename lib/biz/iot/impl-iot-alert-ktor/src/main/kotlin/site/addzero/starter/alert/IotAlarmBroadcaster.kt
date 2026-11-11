package site.addzero.starter.alert

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.biz.iot.alarm.IotAlarmEventPublisher

/**
 * 进程内告警广播。
 *
 * 业务库（规则引擎、画面变量运行时）只依赖 [IotAlarmEventPublisher]；
 * 这里把事件转成热流，由 [IotAlarmSocketController] 按租户过滤后推给 WebSocket 会话。
 * 没有订阅者时 `tryEmit` 直接丢弃，不阻塞写库事务。
 */
@Single(binds = [IotAlarmEventPublisher::class])
class IotAlarmBroadcaster : IotAlarmEventPublisher {
    private val mutableEvents = MutableSharedFlow<IotAlarmEvent>(
        replay = 0,
        extraBufferCapacity = 256,
    )

    override fun publish(event: IotAlarmEvent) {
        mutableEvents.tryEmit(event)
    }

    val events: SharedFlow<IotAlarmEvent> = mutableEvents.asSharedFlow()
}
