package site.addzero.iot.mqtt

import kotlinx.coroutines.channels.Channel
import site.addzero.iot.device.DeviceReading

internal data class MessageFrame(val topic: String, val payload: ByteArray, val receivedAt: Long, val retained: Boolean)

/** Bounded per-consumer queues: overflow fails the subscription instead of silently losing samples. */
internal class MessageInbox {
    private val latest = mutableMapOf<String, MessageFrame>()
    private val consumers = mutableSetOf<Channel<MessageFrame>>()
    @Synchronized fun accept(frame: MessageFrame) {
        latest[frame.topic] = frame
        consumers.forEach { if (!it.trySend(frame).isSuccess) it.close(IllegalStateException("MQTT 消费积压，采集订阅已中断")) }
    }
    @Synchronized fun listen(channel: Channel<MessageFrame>) { consumers.add(channel) }
    @Synchronized fun remove(channel: Channel<MessageFrame>) { consumers.remove(channel) }
    @Synchronized fun close(error: Throwable) { consumers.forEach { it.close(error) } }
    @Synchronized fun frame(topic: String) = latest[topic]
}

internal fun MessageFrame?.reading(key: String, address: TopicAddress, maxAge: Long): DeviceReading {
    if (this == null) return DeviceReading(key, null, "NO_DATA", error = "尚未收到设备报文")
    // MQTT 3 retained messages carry no source timestamp; receiving them does not prove freshness.
    if (retained) return DeviceReading(key, null, "RETAINED", error = "保留消息时间未知，等待设备实时上报")
    if (System.currentTimeMillis() - receivedAt > maxAge) return DeviceReading(key, null, "STALE", receivedAt, "设备数据已过期")
    return try { DeviceReading(key, address.value(payload), "OK", receivedAt) }
    catch (_: Exception) { DeviceReading(key, null, "INVALID_VALUE", receivedAt, "报文不是有效 JSON 或缺少配置字段") }
}
