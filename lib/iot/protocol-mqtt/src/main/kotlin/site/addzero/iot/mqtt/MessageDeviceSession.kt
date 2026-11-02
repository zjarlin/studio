package site.addzero.iot.mqtt

import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.eclipse.paho.client.mqttv3.*
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence
import site.addzero.iot.device.*
import java.util.UUID

internal class MessageDeviceSession(private val settings: BrokerSettings) : StreamingDeviceSession {
    private val client = MqttAsyncClient(settings.broker, "device-${UUID.randomUUID()}", MemoryPersistence())
    private val subscriptions = mutableSetOf<String>()
    private val subscriptionLock = Mutex()
    private val inbox = MessageInbox()
    private var closed = false
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.WRITE, DeviceOperation.OBSERVE)

    suspend fun connect() {
        client.setCallback(object : MqttCallback {
            override fun connectionLost(cause: Throwable?) { inbox.close(IllegalStateException("MQTT 连接已断开", cause)) }
            override fun deliveryComplete(token: IMqttDeliveryToken?) = Unit
            override fun messageArrived(topic: String, message: MqttMessage) {
                if (message.payload.size > 1_048_576) {
                    inbox.close(IllegalStateException("MQTT 报文超过 1 MiB"))
                    return
                }
                inbox.accept(MessageFrame(topic, message.payload.copyOf(), System.currentTimeMillis(), message.isRetained))
            }
        })
        client.connect(settings.options).await()
    }

    private suspend fun subscribe(addresses: List<DeviceAddress>) = subscriptionLock.withLock {
        check(client.isConnected) { "MQTT 连接已断开" }
        val missing = addresses.map { TopicAddress.parse(it.address).topic }.distinct().filter { it !in subscriptions }
        if (missing.isNotEmpty()) {
            val token = client.subscribe(missing.toTypedArray(), IntArray(missing.size) { settings.qos })
            token.await()
            check(token.grantedQos.none { it == 128 }) { "Broker 拒绝订阅主题" }
            subscriptions.addAll(missing)
        }
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        subscribe(addresses)
        val parsed = addresses.map { it to TopicAddress.parse(it.address) }
        withTimeoutOrNull(settings.timeoutMillis) {
            while (parsed.any { (_, a) -> inbox.frame(a.topic)?.retained != false }) {
                check(client.isConnected) { "MQTT 连接已断开" }
                delay(20)
            }
        }
        check(client.isConnected) { "MQTT 连接已断开" }
        return parsed.map { (point, address) -> inbox.frame(address.topic).reading(point.key, address, settings.maxAgeMillis) }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> {
        check(client.isConnected) { "MQTT 连接已断开" }
        return values.map { point ->
            val address = TopicAddress.parse(point.address)
            try {
                client.publish(address.topic, address.payload(point.value), settings.qos, false).await()
                DeviceWriteResult(point.key, "OK", acknowledgement = if (settings.qos == 0) WriteAcknowledgement.TRANSPORT else WriteAcknowledgement.BROKER)
            } catch (error: CancellationException) { throw error }
            catch (_: Exception) { DeviceWriteResult(point.key, "UNKNOWN", "发布结果未知，请回读确认，禁止自动重发") }
        }
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis > 0)
        val parsed = addresses.map { it to TopicAddress.parse(it.address) }
        val channel = Channel<MessageFrame>(1024)
        val qualities = mutableMapOf<String, String>()
        suspend fun report(point: DeviceAddress, address: TopicAddress, frame: MessageFrame?, changedOnly: Boolean) {
            val reading = frame.reading(point.key, address, settings.maxAgeMillis)
            if (!changedOnly || qualities[point.key] != reading.quality) {
                qualities[point.key] = reading.quality
                emit(DeviceObservation(point.key, reading.value, reading.quality, ObservationSource.NATIVE_CHANGE, reading.sourceTimeMillis))
            }
        }
        inbox.listen(channel)
        try {
            subscribe(addresses)
            var nextCheck = 0L
            while (currentCoroutineContext().isActive) {
                check(client.isConnected) { "MQTT 连接已断开" }
                val frame = withTimeoutOrNull(minOf(intervalMillis, settings.maxAgeMillis, 1000)) { channel.receive() }
                if (frame != null) parsed.filter { it.second.topic == frame.topic }.forEach { (p, a) -> report(p, a, frame, false) }
                if (System.currentTimeMillis() >= nextCheck) {
                    parsed.forEach { (p, a) -> report(p, a, inbox.frame(a.topic), true) }
                    nextCheck = System.currentTimeMillis() + minOf(intervalMillis, settings.maxAgeMillis, 1000)
                }
            }
        } finally { inbox.remove(channel); channel.cancel() }
    }

    /** Raw frames are needed by codec-based ingestion, which handles channels itself. */
    override fun frames(topics: List<String>): Flow<DeviceFrame> = flow {
        require(topics.isNotEmpty() && topics.all { it.isNotBlank() && '\u0000' !in it }) { "MQTT 订阅主题不能为空或包含空字符" }
        require(topics.distinct().size == topics.size) { "MQTT 订阅主题不能重复" }
        val channel = Channel<MessageFrame>(1024)
        inbox.listen(channel)
        try {
            subscribe(topics.map { DeviceAddress(it, it) })
            while (currentCoroutineContext().isActive) {
                check(client.isConnected) { "MQTT 连接已断开" }
                val frame = channel.receive()
                emit(DeviceFrame(frame.topic, frame.payload, mapOf(
                    "receivedAt" to frame.receivedAt.toString(),
                    "retained" to frame.retained.toString(),
                )))
            }
        } finally {
            inbox.remove(channel)
            channel.cancel()
        }
    }

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult = throw UnsupportedOperationException("MQTT 动作使用发布指令及反馈点位，不提供原生方法")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> = throw UnsupportedOperationException("使用属性消息配置条件事件")

    override suspend fun close() = withContext(NonCancellable + Dispatchers.IO) {
        if (!closed) {
            closed = true
            inbox.close(IllegalStateException("MQTT 会话已关闭"))
            runCatching { client.disconnectForcibly(0, 1000, false) }
            runCatching { client.close(true) }
        }
        Unit
    }

    private suspend fun IMqttToken.await() = withContext(Dispatchers.IO) {
        runInterruptible { waitForCompletion(settings.timeoutMillis) }
    }
}
