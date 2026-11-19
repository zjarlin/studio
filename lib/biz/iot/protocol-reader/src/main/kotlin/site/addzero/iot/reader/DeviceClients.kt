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

/**
 * 按注册表把连接分派到具体驱动；分派规则集中在 [DeviceClientRegistry]，
 * 这里只负责「显式 driverId 优先 → 连接串前缀 → PLC4X 兜底」的固定顺序。
 */
internal class InstalledDeviceClient(
    factories: List<DeviceClientFactory> = DeviceClientRegistry.defaults(),
) : DeviceClient {
    private val factories = factories
    private val byDriver: Map<String, DeviceClient> = factories
        .flatMap { factory -> factory.driverIds.map { it to factory.client } }
        .toMap()
    private val byPrefix: List<Pair<String, DeviceClient>> = factories
        .flatMap { factory -> factory.uriPrefixes.map { it to factory.client } }
        .sortedByDescending { it.first.length }
    private val industrial: DeviceClient = DeviceClientRegistry.industrial()

    override fun protocols() = (factories.map { it.client } + industrial)
        .flatMap(DeviceClient::protocols)
        .sortedWith(compareBy({ it.code }, { it.driverId }))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) =
        client(connection).validate(connection, addresses)

    override suspend fun connect(connection: DeviceConnection) = client(connection).connect(connection)

    private fun client(connection: DeviceConnection): DeviceClient {
        val driverId = connection.driverId
        if (!driverId.isNullOrBlank()) {
            byDriver[driverId]?.let { return it }
            // PLC4X 驱动按 `plc4x:<协议码>` 声明，具体协议码由连接串再解析。
            if (driverId.startsWith("plc4x:")) return industrial
            throw IllegalArgumentException("设备驱动未安装")
        }
        byPrefix.firstOrNull { connection.connectionString.startsWith(it.first) }?.let { return it.second }
        return industrial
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
