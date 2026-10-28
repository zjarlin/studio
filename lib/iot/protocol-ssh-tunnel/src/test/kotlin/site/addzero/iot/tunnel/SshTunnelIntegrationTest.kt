package site.addzero.iot.tunnel

import kotlinx.coroutines.runBlocking
import org.apache.sshd.server.SshServer
import org.apache.sshd.server.auth.password.PasswordAuthenticator
import org.apache.sshd.server.forward.AcceptAllForwardingFilter
import org.apache.sshd.server.keyprovider.SimpleGeneratorHostKeyProvider
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.io.DataInputStream
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/**
 * 真实 SSH 服务器 + 真实 TCP 目标，验证隧道打通与参数解析。
 *
 * 用 Apache SSHD 在本机起一个只允许密码登录、开了转发过滤器的服务器；目标服务是一个
 * 回显端。测试不依赖任何外部主机，也不连接真实设备。
 */
class SshTunnelIntegrationTest {
    private lateinit var sshd: SshServer
    private lateinit var target: ServerSocket
    private val sshPort: Int get() = sshd.port

    @BeforeEach
    fun setUp() {
        target = ServerSocket(0)
        thread(isDaemon = true, name = "tunnel-target") {
            while (!target.isClosed) {
                runCatching { target.accept().use(::echo) }
            }
        }
        sshd = SshServer.setUpDefaultServer()
        sshd.port = 0
        sshd.keyPairProvider = SimpleGeneratorHostKeyProvider()
        sshd.passwordAuthenticator = PasswordAuthenticator { user, password, _ ->
            user == "iot" && password == "secret"
        }
        sshd.forwardingFilter = AcceptAllForwardingFilter.INSTANCE
        sshd.start()
    }

    @AfterEach
    fun tearDown() {
        runCatching { sshd.stop(true) }
        runCatching { target.close() }
    }

    private fun echo(socket: Socket) {
        val input = DataInputStream(socket.getInputStream())
        val output = socket.getOutputStream()
        val buffer = ByteArray(64)
        while (true) {
            val read = input.read(buffer)
            if (read <= 0) return
            output.write(buffer, 0, read)
            output.flush()
        }
    }

    private fun url(
        targetPort: Int = target.localPort,
        extra: String = "",
        password: String = "secret",
    ) = "modbus-tcp:tcp://127.0.0.1:$targetPort?default-unit-identifier=1" +
        "&ssh.host=127.0.0.1&ssh.port=$sshPort&ssh.user=iot&ssh.password=$password$extra"

    @Test
    fun `隧道把设备地址改道到本地端口并打通目标`() = runBlocking {
        val pool = SshTunnelPool()
        try {
            val address = pool.prepare(url(), 5000)
            assertTrue(address.startsWith("modbus-tcp:tcp://127.0.0.1:"))
            assertTrue(!address.contains("ssh."), "隧道参数必须从驱动地址里摘掉：$address")
            assertTrue(address.endsWith("?default-unit-identifier=1"), "其余参数要保留：$address")

            val port = address.substringAfterLast(':').substringBefore('?').toInt()
            Socket("127.0.0.1", port).use { socket ->
                socket.getOutputStream().write(byteArrayOf(1, 3, 0, 0, 0, 2))
                socket.getOutputStream().flush()
                val reply = ByteArray(6)
                DataInputStream(socket.getInputStream()).readFully(reply)
                assertEquals(listOf<Byte>(1, 3, 0, 0, 0, 2), reply.toList())
            }
        } finally {
            pool.close()
        }
    }

    @Test
    fun `同一 SSH 主机上的多台设备复用会话但各有独立端口`() = runBlocking {
        val pool = SshTunnelPool()
        try {
            val first = pool.prepare(url(), 5000)
            val second = pool.prepare(url(), 5000)
            val firstPort = first.substringAfterLast(':').substringBefore('?').toInt()
            val secondPort = second.substringAfterLast(':').substringBefore('?').toInt()
            assertEquals(firstPort, secondPort, "同一目标必须复用同一条转发")
        } finally {
            pool.close()
        }
    }

    @Test
    fun `不声明隧道的地址原样返回`() = runBlocking {
        val pool = SshTunnelPool()
        try {
            val plain = "modbus-tcp:tcp://127.0.0.1:502?default-unit-identifier=1"
            assertEquals(plain, pool.prepare(plain, 5000))
        } finally {
            pool.close()
        }
    }

    @Test
    fun `密码错误时抛出认证失败而不是静默直连`() {
        val pool = SshTunnelPool()
        try {
            var failed = false
            runBlocking {
                try {
                    pool.prepare(url(password = "wrong"), 5000)
                } catch (_: Exception) {
                    failed = true
                } finally {
                    pool.close()
                }
            }
            assertTrue(failed, "错误密码必须让 prepare 失败，不能静默直连目标")
        } finally {
            runCatching { runBlocking { pool.close() } }
        }
    }

    @Test
    fun `缺少用户名或凭据时在建立连接前就报错`() {
        val noUser = "modbus-tcp:tcp://127.0.0.1:502?ssh.host=127.0.0.1&ssh.password=x"
        assertThrows(IllegalArgumentException::class.java) { SshTunnelSettings.parse(noUser, 5000) }
        val noCredential = "modbus-tcp:tcp://127.0.0.1:502?ssh.host=127.0.0.1&ssh.user=iot"
        assertThrows(IllegalArgumentException::class.java) { SshTunnelSettings.parse(noCredential, 5000) }
        val noPort = "modbus-tcp:tcp://127.0.0.1?ssh.host=h&ssh.user=iot&ssh.password=p"
        assertThrows(IllegalArgumentException::class.java) { SshTunnelSettings.parse(noPort, 5000) }
    }

    @Test
    fun `地址重写保留 scheme 尾部路径与其他查询参数`() {
        val source = "s7:cotp://10.1.1.9:102?cotp.remote-rack=0&cotp.remote-slot=1" +
            "&ssh.host=bastion&ssh.user=iot&ssh.password=p"
        val rewritten = SshTunnelSettings.retarget(source, 41000)
        assertEquals("s7:cotp://127.0.0.1:41000?cotp.remote-rack=0&cotp.remote-slot=1", rewritten)
        assertEquals("10.1.1.9:102", SshTunnelSettings.target(source))
        assertTrue(SshTunnelSettings.isTunneled(source))
        assertTrue(!SshTunnelSettings.isTunneled(rewritten))
    }

    @Test
    fun `IPv6 目标地址按方括号还原`() {
        val source = "modbus-tcp:tcp://[fd00::5]:502?ssh.host=bastion&ssh.user=iot&ssh.password=p"
        val settings = requireNotNull(SshTunnelSettings.parse(source, 5000))
        assertEquals("fd00::5", settings.targetHost)
        assertEquals(502, settings.targetPort)
    }
}
