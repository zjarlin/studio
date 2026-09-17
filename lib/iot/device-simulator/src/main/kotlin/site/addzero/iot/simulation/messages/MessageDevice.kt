package site.addzero.iot.simulation.messages

import io.moquette.broker.Server
import org.eclipse.paho.client.mqttv3.*
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence
import site.addzero.iot.simulation.*
import java.util.Properties
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal class MessageDevice private constructor(private val config: SimulationConfiguration) : RunningSimulation() {
    private val state = MessageState(config.points)
    private val broker = Server()
    private var client: MqttAsyncClient? = null
    private val executor = Executors.newSingleThreadScheduledExecutor { Thread(it, "simulator-telemetry").apply { isDaemon = true } }
    @Volatile private var failure: Throwable? = null
    override val isRunning get() = running && failure == null && client?.isConnected == true
    override var connectionString = ""; private set

    private fun open(options: SimulatorRuntimeOptions) {
        val port = config.availablePort()
        broker.startServer(Properties().apply {
            setProperty("host", config.host); setProperty("port", port.toString())
            setProperty("allow_anonymous", "true"); setProperty("persistence_enabled", "false")
            setProperty("telemetry_enabled", "false"); setProperty("netty.mqtt.message_size", "1048576")
        })
        val host = if (config.host == "0.0.0.0") "127.0.0.1" else config.host
        val device = MqttAsyncClient("tcp://$host:$port", "simulator-${UUID.randomUUID()}", MemoryPersistence()).also { client = it }
        device.setCallback(object : MqttCallback {
            override fun connectionLost(cause: Throwable?) { if (running) failure = cause ?: IllegalStateException("MQTT 连接断开") }
            override fun deliveryComplete(token: IMqttDeliveryToken?) = Unit
            override fun messageArrived(topic: String, message: MqttMessage) {
                if (message.isRetained) return
                // 使用独立队列避免在 Paho 回调中等待发布回执而死锁。
                executor.submit {
                    try { if (state.command(topic, message.payload)) publish(options.commandTimeoutMillis) }
                    catch (_: IllegalArgumentException) { /* 非法指令不改变设备值。 */ }
                    catch (_: tools.jackson.core.JacksonException) { /* 非 JSON 指令不能执行。 */ }
                    catch (error: Throwable) { if (running) failure = error }
                }
            }
        })
        device.connect(MqttConnectOptions().apply { isCleanSession = true; connectionTimeout = 5 }).waitForCompletion(options.startupTimeoutMillis)
        state.commandTopics.forEach { device.subscribe(it, config.mqtt.qos).waitForCompletion(options.commandTimeoutMillis) }
        connectionString = config.endpoint(port)
        running = true
        publish(options.commandTimeoutMillis)
        if (config.mqtt.publishIntervalMillis > 0) executor.scheduleWithFixedDelay({
            try { publish(options.commandTimeoutMillis) } catch (error: Throwable) { if (running) failure = error }
        }, config.mqtt.publishIntervalMillis, config.mqtt.publishIntervalMillis, TimeUnit.MILLISECONDS)
    }
    private fun publish(timeout: Long = 5000) {
        state.payloads().forEach { (topic, payload) -> client!!.publish(topic, payload, config.mqtt.qos, config.mqtt.retained).waitForCompletion(timeout) }
    }
    override suspend fun update(values: Map<String, Any>) {
        checkRunning()
        executor.submit { state.update(values); publish() }.let { future ->
            try { future.get(10, TimeUnit.SECONDS) } catch (e: java.util.concurrent.ExecutionException) { throw e.cause ?: e }
        }
    }
    override suspend fun snapshot(): Map<String, Any> { checkRunning(); return state.snapshot() }
    override suspend fun stop() {
        running = false
        executor.shutdownNow()
        client?.let { c -> runCatching { c.disconnectForcibly(0, 1000, false) }; runCatching { c.close(true) } }
        runCatching { broker.stopServer() }
        executor.awaitTermination(5, TimeUnit.SECONDS)
    }
    companion object {
        suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice {
            val device = MessageDevice(configuration)
            try { device.open(options); return device } catch (error: Throwable) { device.stop(); throw error }
        }
    }
}
