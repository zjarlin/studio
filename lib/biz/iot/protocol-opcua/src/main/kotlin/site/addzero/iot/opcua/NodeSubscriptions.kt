package site.addzero.iot.opcua

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.runInterruptible
import org.eclipse.milo.opcua.sdk.client.subscriptions.OpcUaMonitoredItem
import org.eclipse.milo.opcua.sdk.client.subscriptions.OpcUaSubscription
import org.eclipse.milo.opcua.stack.core.AttributeId
import org.eclipse.milo.opcua.stack.core.types.builtin.NodeId
import org.eclipse.milo.opcua.stack.core.types.builtin.QualifiedName
import org.eclipse.milo.opcua.stack.core.types.structured.ContentFilter
import org.eclipse.milo.opcua.stack.core.types.structured.EventFilter
import org.eclipse.milo.opcua.stack.core.types.structured.SimpleAttributeOperand
import site.addzero.iot.device.*
import java.util.concurrent.atomic.AtomicBoolean

internal fun NodeDeviceSession.observeNodes(addresses: List<DeviceAddress>, intervalMillis: Long) = callbackFlow {
    checkOpen()
    require(intervalMillis in 100..86_400_000) { "订阅周期不合法" }
    val subscription = OpcUaSubscription(client, intervalMillis.toDouble())
    val release = onClose { close() }
    // 在 callbackFlow 的直接作用域里取好引用，避免嵌套 launch 里的隐式接收者歧义。
    val active = sessionActive
    val lostConnection = { close(IllegalStateException("OPC UA 会话已断开，请重新建立会话")) }
    var monitor: Job? = null
    try {
        addresses.forEach { address ->
            val item = OpcUaMonitoredItem.newDataItem(NodeId.parse(address.address))
            val initial = AtomicBoolean(true)
            item.setDataValueListener { _, value ->
                val result = trySend(DeviceObservation(address.key, value.value.value.neutral(), value.statusCode.quality(),
                    ObservationSource.NATIVE_CHANGE, value.sourceTime?.javaInstant?.toEpochMilli(), initial.getAndSet(false)))
                if (result.isFailure) close(IllegalStateException("属性订阅消费者处理不及时"))
            }
            subscription.addMonitoredItem(item)
        }
        runInterruptible(Dispatchers.IO) { subscription.create(); subscription.synchronizeMonitoredItems() }
        // 会话失活后 Milo 的订阅可能既不推送也不报错，观察流会静默挂住。
        // 与 PLC4X 侧 isConnected 监视一致：每 250ms 检查一次，失活即终止 Flow 触发宿主重连。
        monitor = launch {
            while (isActive) {
                delay(250)
                if (!active.get()) {
                    lostConnection()
                    break
                }
            }
        }
        awaitClose { }
    } finally {
        monitor?.cancel()
        release()
        withContext(NonCancellable + Dispatchers.IO) { runCatching { subscription.delete() } }
    }
}

internal fun NodeDeviceSession.observeEvents(input: DeviceEventSubscription) = callbackFlow {
    checkOpen()
    val fields = input.fields.ifEmpty { listOf("EventId", "EventType", "SourceName", "Time", "Message", "Severity") }
    val operands = fields.map { field ->
        SimpleAttributeOperand(NodeId.parse("i=2041"), field.split('/').map { QualifiedName(0, it) }.toTypedArray(), AttributeId.Value.uid(), null)
    }.toTypedArray()
    val item = OpcUaMonitoredItem.newEventItem(NodeId.parse(input.address), EventFilter(operands, ContentFilter(null)))
    val subscription = OpcUaSubscription(client, 250.0)
    val release = onClose { close() }
    val active = sessionActive
    val lostConnection = { close(IllegalStateException("OPC UA 会话已断开，请重新建立会话")) }
    var monitor: Job? = null
    item.setEventValueListener { _, values ->
        val data = fields.zip(values.map { it.value.neutral() }).toMap()
        if (trySend(DeviceObservation(input.address, data, "OK", ObservationSource.NATIVE_EVENT)).isFailure)
            close(IllegalStateException("事件订阅消费者处理不及时"))
    }
    try {
        subscription.addMonitoredItem(item)
        runInterruptible(Dispatchers.IO) { subscription.create(); subscription.synchronizeMonitoredItems() }
        monitor = launch {
            while (isActive) {
                delay(250)
                if (!active.get()) {
                    lostConnection()
                    break
                }
            }
        }
        awaitClose { }
    } finally {
        monitor?.cancel()
        release()
        withContext(NonCancellable + Dispatchers.IO) { runCatching { subscription.delete() } }
    }
}
