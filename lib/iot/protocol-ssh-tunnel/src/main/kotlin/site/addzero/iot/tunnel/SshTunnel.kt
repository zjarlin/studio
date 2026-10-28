package site.addzero.iot.tunnel

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.apache.sshd.client.SshClient
import org.apache.sshd.client.keyverifier.ServerKeyVerifier
import org.apache.sshd.client.session.ClientSession
import org.apache.sshd.common.config.keys.KeyUtils
import org.apache.sshd.common.util.net.SshdSocketAddress
import java.net.SocketAddress
import java.security.PublicKey
import java.util.concurrent.TimeUnit

/**
 * 一条 SSH 会话及其本地端口转发。
 *
 * 隧道把「远端目标」改道成 `127.0.0.1:<localPort>`，驱动照常连本地端口，因此任何 TCP 驱动
 * 都能走隧道，不需要驱动自己会 SSH。同一台 SSH 主机上的多条设备转发共享这一个会话，
 * 但每条转发各自持有独立端口，互不影响。
 */
class SshTunnel private constructor(
    private val client: SshClient,
    private val session: ClientSession,
    private val settings: SshTunnelSettings,
) : AutoCloseable {
    private val forwards = linkedMapOf<Pair<String, Int>, Int>()

    /** 会话失效后必须整体重建，不能继续往旧会话上加转发。 */
    val alive: Boolean get() = session.isOpen

    /** 取（必要时新建）到 `host:port` 的本地端口。 */
    suspend fun forward(host: String, port: Int): Int {
        synchronized(forwards) {
            forwards[host to port]?.let { return it }
        }
        val localPort = withContext(Dispatchers.IO) {
            runInterruptible {
                session.startLocalPortForwarding(
                    // 端口 0 = 由系统分配空闲端口，避免多设备并发抢占固定端口。
                    SshdSocketAddress("127.0.0.1", 0),
                    SshdSocketAddress(host, port),
                ).port
            }
        }
        synchronized(forwards) { forwards[host to port] = localPort }
        return localPort
    }

    override fun close() {
        runCatching { session.close(false) }
        runCatching { client.stop() }
    }

    override fun toString(): String = "SshTunnel(${settings.endpoint()})"

    companion object {
        /**
         * 建立 SSH 会话。
         *
         * 只在本机回环地址监听转发端口：隧道是进程内的私有通道，不能变成对外暴露的入口。
         */
        suspend fun open(settings: SshTunnelSettings): SshTunnel = withContext(Dispatchers.IO) {
            val client = SshClient.setUpDefaultClient()
            client.serverKeyVerifier = FingerprintVerifier(settings.fingerprint)
            client.start()
            var session: ClientSession? = null
            try {
                val timeouts = settings.connectTimeoutMillis.toLong()
                session = client.connect(settings.user, settings.host, settings.port)
                    .verify(timeouts, TimeUnit.MILLISECONDS).session
                settings.password?.let { session.addPasswordIdentity(it) }
                settings.privateKey?.let { key ->
                    val passphrase = settings.passphrase
                    SshKeys.load(key, passphrase).forEach(session::addPublicKeyIdentity)
                }
                runInterruptible { session.auth().verify(timeouts, TimeUnit.MILLISECONDS) }
                SshTunnel(client, session, settings)
            } catch (error: Throwable) {
                runCatching { session?.close(false) }
                runCatching { client.stop() }
                throw error
            }
        }
    }
}

/** 只信任显式登记的指纹；未配置时接受，便于首次接入后补登记。 */
private class FingerprintVerifier(private val expected: String?) : ServerKeyVerifier {
    override fun verifyServerKey(session: ClientSession, address: SocketAddress, key: PublicKey): Boolean {
        val wanted = expected?.trim()?.takeIf(String::isNotEmpty) ?: return true
        return KeyUtils.getFingerPrint(key).equals(wanted, ignoreCase = true)
    }
}
