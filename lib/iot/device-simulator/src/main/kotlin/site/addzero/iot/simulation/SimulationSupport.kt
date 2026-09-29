package site.addzero.iot.simulation

import java.net.InetAddress
import java.net.ServerSocket

internal fun SimulationConfiguration.availablePort(): Int = if (port != 0) port else
    ServerSocket(0, 1, InetAddress.getByName(host)).use { it.localPort }

internal fun SimulationConfiguration.endpoint(port: Int): String {
    val clientHost = if (host == "0.0.0.0") "127.0.0.1" else host
    val options = when (protocol) {
        "s7" -> "?remote-rack=0&remote-slot=1&controller-type=S7_1200"
        "mqtt" -> "?qos=${mqtt.qos}&max-age-ms=10000"
        "opcua" -> "/simulator?discovery=false&security-policy=NONE&message-security=NONE&tls.verify=false&endpoint-host=$clientHost"
        else -> "?default-unit-identifier=$unitId"
    }
    return "$protocol:${if (protocol == "s7") "cotp" else "tcp"}://$clientHost:$port$options"
}

internal abstract class RunningSimulation : SimulatedDevice {
    @Volatile protected var running = false
    override val isRunning get() = running
    override suspend fun emit(identifier: String, fields: Map<String, Any>) {
        throw IllegalArgumentException("当前协议不提供原生事件")
    }
    protected fun checkRunning() = check(isRunning) { "模拟器已停止" }
}
