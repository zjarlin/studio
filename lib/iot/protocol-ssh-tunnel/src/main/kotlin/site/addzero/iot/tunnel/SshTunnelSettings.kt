package site.addzero.iot.tunnel

import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/**
 * 连接地址里的 SSH 隧道参数。
 *
 * 隧道不是独立协议驱动：它只是把某个 TCP 地址改道到 SSH 服务器另一端，因此统一用连接
 * 地址的 `ssh.*` 查询参数表达，任何 TCP 驱动都能复用：
 *
 * ```
 * modbus-tcp:tcp://10.0.0.5:502?default-unit-identifier=1
 *   &ssh.host=gateway.example.com&ssh.port=22&ssh.user=iot&ssh.password=***
 * ```
 *
 * 参数摘掉后，剩下的仍是合法直连地址，驱动本身不需要知道隧道存在。
 */
data class SshTunnelSettings(
    val host: String,
    val port: Int,
    val user: String,
    val password: String?,
    val privateKey: String?,
    val passphrase: String?,
    /** 可选主机公钥指纹（SHA256:…）；提供时必须匹配，否则拒绝连接。 */
    val fingerprint: String?,
    val connectTimeoutMillis: Int,
    /** 隧道转发目标主机，来自连接地址本身。 */
    val targetHost: String,
    val targetPort: Int,
) {
    init {
        require(host.isNotBlank()) { "SSH 隧道缺少 ssh.host" }
        require(port in 1..65535) { "SSH 隧道端口须为 1 到 65535" }
        require(user.isNotBlank()) { "SSH 隧道缺少 ssh.user" }
        require(password != null || privateKey != null) { "SSH 隧道需要 ssh.password 或 ssh.private-key" }
        require(connectTimeoutMillis in 500..60_000) { "SSH 隧道连接超时须为 0.5 至 60 秒" }
        require(targetHost.isNotBlank()) { "SSH 隧道缺少转发目标主机" }
        require(targetPort in 1..65535) { "SSH 隧道转发目标端口须为 1 到 65535" }
    }

    /** 同一条 SSH 会话可以复用给多个设备；缓存键不含超时，超时只影响首次握手。 */
    internal fun identity(): String = listOf(host, port, user, password, privateKey, passphrase, fingerprint).joinToString("\u0000")

    companion object {
        const val HOST = "ssh.host"
        const val PORT = "ssh.port"
        const val USER = "ssh.user"
        const val PASSWORD = "ssh.password"
        const val PRIVATE_KEY = "ssh.private-key"
        const val PASSPHRASE = "ssh.passphrase"
        const val FINGERPRINT = "ssh.fingerprint"

        private val KEYS = setOf(HOST, PORT, USER, PASSWORD, PRIVATE_KEY, PASSPHRASE, FINGERPRINT)

        /** 该地址是否声明了 SSH 隧道。 */
        fun isTunneled(connectionString: String): Boolean = options(connectionString).containsKey(HOST)

        /** 读取隧道参数；地址没有 `ssh.host` 时返回 null。 */
        fun parse(connectionString: String, timeoutMillis: Long): SshTunnelSettings? {
            val options = options(connectionString)
            val host = options[HOST]?.takeIf(String::isNotBlank) ?: return null
            val user = options[USER]?.takeIf(String::isNotBlank)
                ?: throw IllegalArgumentException("SSH 隧道缺少 ssh.user")
            val target = target(connectionString)
            val port = target.substringAfterLast(':').toIntOrNull()
                ?: throw IllegalArgumentException("SSH 隧道要求地址显式写出端口：$target")
            return SshTunnelSettings(
                host = host,
                port = options[PORT]?.toIntOrNull() ?: 22,
                user = user,
                password = options[PASSWORD],
                privateKey = options[PRIVATE_KEY],
                passphrase = options[PASSPHRASE],
                fingerprint = options[FINGERPRINT],
                connectTimeoutMillis = timeoutMillis.toInt(),
                targetHost = target.substringBeforeLast(':').removeSurrounding("[", "]"),
                targetPort = port,
            )
        }

        /** 摘掉 `ssh.*` 参数后的直连地址；其余查询参数原样保留。 */
        fun strip(connectionString: String): String {
            val queryStart = connectionString.indexOf('?')
            if (queryStart < 0) return connectionString
            val base = connectionString.substring(0, queryStart)
            val kept = rawParameters(connectionString).filterNot { (rawName, _) -> decode(rawName) in KEYS }
            if (kept.isEmpty()) return base
            return base + "?" + kept.joinToString("&") { (rawName, rawValue) -> "$rawName=$rawValue" }
        }

        /** 把地址目标换成隧道本地端口。scheme 与其余查询参数保持不变。 */
        fun retarget(connectionString: String, localPort: Int): String {
            val stripped = strip(connectionString)
            val schemeEnd = stripped.indexOf("://")
            require(schemeEnd > 0) { "SSH 隧道只支持带 scheme 的地址：$stripped" }
            val scheme = stripped.substring(0, schemeEnd)
            val queryStart = stripped.indexOf('?', schemeEnd)
            val authorityEnd = if (queryStart < 0) stripped.length else queryStart
            val suffix = if (queryStart < 0) "" else stripped.substring(queryStart)
            val authority = stripped.substring(schemeEnd + 3, authorityEnd)
            val at = authority.lastIndexOf('@')
            val userInfo = if (at < 0) "" else authority.substring(0, at + 1)
            val hostPort = if (at < 0) authority else authority.substring(at + 1)
            require(hostPort.isNotBlank()) { "SSH 隧道要求地址带主机名：$stripped" }
            return "$scheme://${userInfo}127.0.0.1:$localPort$suffix"
        }

        /** 原始目标 `host:port`，用于日志与错误提示（不含凭据）。 */
        fun target(connectionString: String): String {
            val stripped = strip(connectionString)
            val schemeEnd = stripped.indexOf("://")
            val text = if (schemeEnd < 0) {
                stripped.substringBefore('?')
            } else {
                val queryStart = stripped.indexOf('?', schemeEnd)
                val authorityEnd = if (queryStart < 0) stripped.length else queryStart
                stripped.substring(schemeEnd + 3, authorityEnd)
            }
            return text.substringAfterLast('@')
        }

        private fun options(connectionString: String): Map<String, String> {
            val queryStart = connectionString.indexOf('?')
            if (queryStart < 0) return emptyMap()
            return connectionString.substring(queryStart + 1)
                .split('&')
                .filter(String::isNotBlank)
                .associate { parameter ->
                    decode(parameter.substringBefore('=')) to decode(parameter.substringAfter('=', ""))
                }
        }

        private fun rawParameters(connectionString: String): List<Pair<String, String>> {
            val queryStart = connectionString.indexOf('?')
            if (queryStart < 0) return emptyList()
            return connectionString.substring(queryStart + 1)
                .split('&')
                .filter(String::isNotBlank)
                .map { parameter -> parameter.substringBefore('=') to parameter.substringAfter('=', "") }
        }

        private fun decode(text: String): String = URLDecoder.decode(text, StandardCharsets.UTF_8)
    }
}

/** 便于在报错与界面里显示隧道端点，不含用户名与口令。 */
internal fun SshTunnelSettings.endpoint(): String = "$host:$port"
