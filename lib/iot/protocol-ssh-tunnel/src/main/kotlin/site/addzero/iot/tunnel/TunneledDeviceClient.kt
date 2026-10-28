package site.addzero.iot.tunnel

import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.device.DeviceSession

/**
 * 在任意驱动前面加一层 SSH 隧道。
 *
 * 隧道与具体协议无关：本类只把 `ssh.*` 参数解析成一条本地端口转发，再把改写后的地址交给
 * 内层驱动。读取、写入、订阅、事件语义全部由内层驱动保持不变，因此 PLC4X、自定义帧、
 * MQTT 等驱动都不需要各自实现 SSH。
 *
 * 校验（[validate]）不下发连接、也不建立隧道：语法检查必须离线可用，抓不到网络错误
 * 不等于地址有问题。
 */
class TunneledDeviceClient(
    private val delegate: DeviceClient,
    private val pool: SshTunnelPool = SshTunnelPool(),
) : DeviceClient {
    override fun protocols(): List<DeviceProtocol> = delegate.protocols()

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        require(!SshTunnelSettings.isTunneled(connection.connectionString) || !isSerial(connection.connectionString)) {
            "串口连接不能走 SSH 隧道，请改用串口服务器或 TCP 网关"
        }
        // 隧道参数必须在语法层就合法，否则要等到采集时才失败。
        SshTunnelSettings.parse(connection.connectionString, connection.timeoutMillis)
        delegate.validate(connection, addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        require(!isSerial(connection.connectionString)) { "串口连接不能走 SSH 隧道，请改用串口服务器或 TCP 网关" }
        val address = pool.prepare(connection.connectionString, connection.timeoutMillis)
        return delegate.connect(connection.copy(connectionString = address))
    }

    /** 关闭全部隧道，供运行态停用采集时释放 SSH 会话。 */
    suspend fun close() = pool.close()

    private fun isSerial(address: String): Boolean = address.contains(":serial://")
}
