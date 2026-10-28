package site.addzero.iot.tunnel

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * 隧道池：一条 SSH 会话供其上的全部设备复用。
 *
 * 一条产线的 PLC 通常都在同一个网关后面，逐台设备各开一条 SSH 会话既慢又容易撞上网关的
 * MaxSessions 限制。这里按 SSH 端点（主机/端口/账号/凭据）复用会话，转发按目标地址区分。
 * 会话断开后旧隧道整体作废，[prepare] 重建后再交地址给驱动。
 */
class SshTunnelPool {
    private val mutex = Mutex()
    private val tunnels = mutableMapOf<String, SshTunnel>()

    /**
     * 为某条设备连接准备可用地址。
     *
     * 地址没有 `ssh.*` 参数时原样返回，调用方无需判断；有参数则返回指向本地转发端口的地址。
     */
    suspend fun prepare(connectionString: String, timeoutMillis: Long): String {
        val settings = SshTunnelSettings.parse(connectionString, timeoutMillis) ?: return connectionString
        val tunnel = mutex.withLock {
            val existing = tunnels[settings.identity()]?.takeIf { it.alive }
            if (existing != null) {
                existing
            } else {
                tunnels.remove(settings.identity())?.close()
                SshTunnel.open(settings).also { tunnels[settings.identity()] = it }
            }
        }
        val localPort = tunnel.forward(settings.targetHost, settings.targetPort)
        return SshTunnelSettings.retarget(connectionString, localPort)
    }

    /** 关闭全部隧道；运行态停用采集或重建连接时调用。 */
    suspend fun close() = mutex.withLock {
        tunnels.values.forEach { runCatching { it.close() } }
        tunnels.clear()
        Unit
    }
}
