package site.addzero.iot.mqtt

import org.eclipse.paho.client.mqttv3.MqttConnectOptions
import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder

internal class BrokerSettings(connection: DeviceConnection) {
    private val uri = URI(connection.connectionString.removePrefix("mqtt:"))
    private val parameters = uri.rawQuery.orEmpty().split('&').filter { it.isNotBlank() }.associate {
        URLDecoder.decode(it.substringBefore('='), Charsets.UTF_8) to URLDecoder.decode(it.substringAfter('=', ""), Charsets.UTF_8)
    }
    val qos = parameters["qos"]?.toInt() ?: 1
    val maxAgeMillis = parameters["max-age-ms"]?.toLong() ?: 10_000L
    val timeoutMillis = connection.timeoutMillis
    val broker: String
    val options = MqttConnectOptions()
    init {
        require(connection.driverId == null || connection.driverId == "mqtt") { "驱动与 MQTT 连接不匹配" }
        require(uri.scheme in setOf("tcp", "ssl") && uri.host != null && uri.userInfo == null && uri.fragment == null && uri.path.isNullOrEmpty()) { "使用 mqtt:tcp://主机:端口 或 mqtt:ssl://主机:端口" }
        require(parameters.keys.all { it in setOf("username", "password", "qos", "max-age-ms", "keep-alive") }) { "未知 MQTT 连接参数" }
        require(qos in 0..2 && maxAgeMillis in 500..86_400_000) { "QoS 须为 0 至 2，数据有效期须为 500 至 86400000 毫秒" }
        val keepAlive = parameters["keep-alive"]?.toInt() ?: 10
        require(keepAlive in 1..65535) { "MQTT 心跳须为 1 至 65535 秒" }
        broker = URI(uri.scheme, null, uri.host, if (uri.port == -1) if (uri.scheme == "ssl") 8883 else 1883 else uri.port, null, null, null).toString()
        options.apply {
            mqttVersion = MqttConnectOptions.MQTT_VERSION_3_1_1
            isCleanSession = true
            isAutomaticReconnect = false // Host reconnects subscriptions; writes are never replayed.
            connectionTimeout = ((timeoutMillis + 999) / 1000).toInt()
            keepAliveInterval = keepAlive
            parameters["username"]?.let { userName = it }
            parameters["password"]?.let { password = it.toCharArray() }
        }
    }
}
