package site.addzero.iot.reader

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.apache.plc4x.java.api.exceptions.PlcNotImplementedException
import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.device.DeviceSession
import site.addzero.iot.opcua.NodeDeviceClients
import site.addzero.iot.mqtt.MessageDeviceClients
import site.addzero.iot.http.HttpDeviceClients
import site.addzero.iot.coap.CoapDeviceClients
import site.addzero.iot.bacnet.BacnetDeviceClients
import site.addzero.iot.fins.FinsDeviceClients
import site.addzero.iot.dlt645.Dlt645DeviceClients
import site.addzero.iot.cjt188.Cjt188DeviceClients
import site.addzero.iot.mewtocol.MewtocolDeviceClients
import site.addzero.iot.mtsics.MtsicsDeviceClients
import site.addzero.iot.iec61850.Iec61850DeviceClients
import site.addzero.iot.gb28181.Gb28181DeviceClients
import site.addzero.iot.custom.CustomDeviceClients
import site.addzero.iot.modbusstrict.StrictModbusDeviceClients
import site.addzero.iot.tunnel.TunneledDeviceClient

object DeviceClients {
    /**
     * 本进程共享的驱动入口。
     *
     * 外层固定包一层 SSH 隧道：`ssh.*` 参数只在这层被解释，任何驱动都不必知道隧道存在。
     * 隧道池按进程复用 SSH 会话，因此这里必须是单例而不是每次 create 一条新池子。
     */
    fun create(): DeviceClient = TunneledDeviceClient(InstalledDeviceClient())
}

/**
 * DI 注入的 `DeviceClient` 必须与 [DeviceClients.create] 是同一条装配链。
 *
 * 曾经把 [InstalledDeviceClient] 直接标成 `@Single`：Koin 按它实现的类型注册，
 * 宿主注入 `DeviceClient` 时拿到的是裸驱动，连接地址里的 `ssh.*` 被 PLC4X 当成未知参数
 * 忽略（生产日志可见 "parameter 'ssh.host' is not known to driver 's7' and is ignored"），
 * 隧道能力因此整体失效且没有报错。用委托把隧道层固定在最外层，并保持进程级单例。
 */
@Single
internal class DefaultDeviceClient : DeviceClient {
    internal val delegate: DeviceClient = DeviceClients.create()
    override fun protocols() = delegate.protocols()
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = delegate.validate(connection, addresses)
    override suspend fun connect(connection: DeviceConnection) = delegate.connect(connection)
}

internal class InstalledDeviceClient : DeviceClient {
    private val industrial = IndustrialDeviceClient()
    private val nodes = NodeDeviceClients.create()
    private val messages = MessageDeviceClients.create()
    private val documents = HttpDeviceClients.create()
    private val resources = CoapDeviceClients.create()
    private val buildings = BacnetDeviceClients.create()
    private val controllers = FinsDeviceClients.create()
    private val meters = Dlt645DeviceClients.create()
    private val consumptionMeters = Cjt188DeviceClients.create()
    private val programmableControllers = MewtocolDeviceClients.create()
    private val weighingTerminals = MtsicsDeviceClients.create()
    private val substations = Iec61850DeviceClients.create()
    private val videoSignaling = Gb28181DeviceClients.create()
    private val customFrames = CustomDeviceClients.create()
    private val strictModbus = StrictModbusDeviceClients.create()
    override fun protocols() = (industrial.protocols() + nodes.protocols() + messages.protocols() + documents.protocols() + resources.protocols() + buildings.protocols() + controllers.protocols() + meters.protocols() + consumptionMeters.protocols() + programmableControllers.protocols() + weighingTerminals.protocols() + substations.protocols() + videoSignaling.protocols() + customFrames.protocols() + strictModbus.protocols()).sortedWith(compareBy({ it.code }, { it.driverId }))
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = client(connection).validate(connection, addresses)
    override suspend fun connect(connection: DeviceConnection) = client(connection).connect(connection)
    private fun client(connection: DeviceConnection): DeviceClient = when {
        connection.driverId in setOf("custom-tcp", "custom-udp") -> customFrames
        connection.driverId == "modbus-strict" -> strictModbus
        connection.driverId == "mtsics" -> weighingTerminals
        connection.driverId == "iec61850" -> substations
        connection.driverId == "gb28181" -> videoSignaling
        connection.driverId == "mewtocol" -> programmableControllers
        connection.driverId == "cjt188" -> consumptionMeters
        connection.driverId == "dlt645" -> meters
        connection.driverId == "fins" -> controllers
        connection.driverId == "bacnet" -> buildings
        connection.driverId == "coap" -> resources
        connection.driverId in setOf("http-json", "mtconnect") -> documents
        connection.driverId == "mqtt" -> messages
        connection.driverId == "opcua" -> nodes
        connection.driverId?.startsWith("plc4x:") == true -> industrial
        connection.driverId != null -> throw IllegalArgumentException("设备驱动未安装")
        connection.connectionString.startsWith("custom:") -> customFrames
        connection.connectionString.startsWith("mtsics:") -> weighingTerminals
        connection.connectionString.startsWith("iec61850:") -> substations
        connection.connectionString.startsWith("gb28181:") -> videoSignaling
        connection.connectionString.startsWith("mewtocol:") -> programmableControllers
        connection.connectionString.startsWith("cjt188:") -> consumptionMeters
        connection.connectionString.startsWith("dlt645:") -> meters
        connection.connectionString.startsWith("fins:") -> controllers
        connection.connectionString.startsWith("bacnet:") -> buildings
        connection.connectionString.startsWith("coap://") -> resources
        connection.connectionString.startsWith("http-json:") || connection.connectionString.startsWith("mtconnect:") ||
            connection.connectionString.startsWith("http://") || connection.connectionString.startsWith("https://") -> documents
        connection.connectionString.startsWith("mqtt:") -> messages
        connection.connectionString.startsWith("opcua:") || connection.connectionString.startsWith("opc.tcp:") -> nodes
        else -> industrial
    }
}

internal class IndustrialDeviceClient : DeviceClient {
    private val manager = discoverDrivers()

    override fun protocols(): List<DeviceProtocol> = manager.protocolCodes.sorted().map { manager.getDriver(it).descriptor() }

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        val driver = manager.getDriverForUrl(connection.connectionString)
        require(connection.driverId == null || connection.driverId == "plc4x:${driver.protocolCode}") { "驱动与连接协议不匹配" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        addresses.forEach { address ->
            // 寄存器取位由平台侧解析（PLC4X 不接受该语法），只校验语法本身。
            if (RegisterBitAddress.parse(address.address) != null) {
                return@forEach
            }
            try {
                driver.prepareTag(address.address)
            } catch (_: PlcNotImplementedException) {
                // Some SDK drivers validate addresses only when building a connected request.
            }
        }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession =
        if (connection.connectionString.substringAfter(':').startsWith("serial://"))
            SerialDeviceSession.open(connection) { connectNative(connection) }
        else connectNative(connection)

    private suspend fun connectNative(connection: DeviceConnection): DeviceSession = withContext(Dispatchers.IO) {
        validate(connection)
        val driver = manager.getDriverForUrl(connection.connectionString)
        val url = connection.connectionString.withTimeoutOptions(connection.timeoutMillis)
        val native = driver.getConnection(url)
        try {
            runInterruptible { native.connect() }
            IndustrialDeviceSession(native, connection.timeoutMillis)
        } catch (error: Throwable) {
            runCatching { native.close() }
            throw error
        }
    }
}

/**
 * 把平台的通信超时下发给 PLC4X。
 *
 * 参数名必须按驱动区分：S7 走 COTP 传输，只认 `cotp.connect-timeout-ms`；写成
 * `tcp.connect-timeout-ms` 会被 PLC4X 当成未知参数**静默忽略**，配置的超时实际不生效 ——
 * 现场表现就是连接一直按驱动默认值死等，采集间隔与退避全部失真。
 */
internal fun String.withTimeoutOptions(timeoutMillis: Long): String {
    val base = substringBefore('?')
    val options = substringAfter('?', "").split('&').filter(String::isNotBlank)
        .associate { it.substringBefore('=') to it.substringAfter('=', "") }.toMutableMap()
    if (plc4xProtocol() == "s7") {
        options["cotp.connect-timeout-ms"] = timeoutMillis.toString()
    } else {
        options["request-timeout-ms"] = timeoutMillis.toString()
        options["tcp.connect-timeout-ms"] = timeoutMillis.toString()
    }
    return base + "?" + options.entries.joinToString("&") { "${it.key}=${it.value}" }
}

/** `plc4x:s7:cotp://...` 与 `s7:cotp://...` 都得到 `s7`。 */
internal fun String.plc4xProtocol(): String = removePrefix("plc4x:").substringBefore(':')
