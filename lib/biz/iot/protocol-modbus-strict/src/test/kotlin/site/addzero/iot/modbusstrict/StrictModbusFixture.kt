package site.addzero.iot.modbusstrict

import java.io.InputStream
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** 对每个请求的处置方式。 */
internal sealed interface FixtureAction {
    /** 正常应答；[pollute] 为真时先塞一帧「事务号相同、字节数不符」的污染帧。 */
    data class Reply(val pollute: Boolean = false) : FixtureAction

    /** 先应答再关闭连接，模拟现场网关每次连接只服务 2–3 次交换。 */
    data class ReplyThenClose(val pollute: Boolean = false) : FixtureAction

    /** 不应答也不关闭：模拟连接被对端半关闭后我方只顾等待的情形。 */
    data object Silent : FixtureAction

    /** 直接关闭连接，不应答。 */
    data object Close : FixtureAction
}

/**
 * 最小 Modbus TCP 从站，用于验证连接重建与按块降级。
 *
 * 寄存器值取「PDU 偏移 + 序号」，客户端据此可以逐点校验自己拿到的确实是自己请求的那一块，
 * 而不是邻居或被缓存的数据。
 */
internal class StrictModbusFixture(
    private val action: (offset: Int, quantity: Int, connection: Int, sequence: Int) -> FixtureAction,
) : AutoCloseable {
    private val server = ServerSocket(0)
    private val connections = AtomicInteger(0)
    private val requests = java.util.concurrent.ConcurrentHashMap<Int, AtomicInteger>()
    private val worker = thread(isDaemon = true, name = "modbus-strict-fixture") { acceptLoop() }

    val port: Int get() = server.localPort

    /** 服务端实际建过的连接数，用来断言客户端确实重连过。 */
    val connectionCount: Int get() = connections.get()

    /** 某个 PDU 偏移被请求过的次数（跨连接累计）。 */
    fun requestCount(offset: Int): Int = requests[offset]?.get() ?: 0

    private fun acceptLoop() {
        while (!server.isClosed) {
            val socket = try {
                server.accept()
            } catch (_: Exception) {
                return
            }
            val connection = connections.incrementAndGet()
            thread(isDaemon = true, name = "modbus-strict-fixture-$connection") {
                runCatching { socket.use { serve(it, connection) } }
            }
        }
    }

    private fun serve(socket: Socket, connection: Int) {
        socket.soTimeout = 1000
        val input = socket.getInputStream()
        val output = socket.getOutputStream()
        var sequence = 0
        while (true) {
            val head = input.readFully(7) ?: return
            val request = input.readFully(5) ?: return
            sequence++
            val function = request[0].toInt() and 0xff
            val offset = ((request[1].toInt() and 0xff) shl 8) or (request[2].toInt() and 0xff)
            val quantity = ((request[3].toInt() and 0xff) shl 8) or (request[4].toInt() and 0xff)
            requests.getOrPut(offset) { AtomicInteger(0) }.incrementAndGet()
            when (val next = action(offset, quantity, connection, sequence)) {
                is FixtureAction.Reply -> {
                    if (next.pollute) output.write(pollutedFrame(head, function, offset, quantity))
                    output.write(response(head, function, offset, quantity))
                    output.flush()
                }
                is FixtureAction.ReplyThenClose -> {
                    if (next.pollute) output.write(pollutedFrame(head, function, offset, quantity))
                    output.write(response(head, function, offset, quantity))
                    output.flush()
                    return
                }
                FixtureAction.Silent -> Unit
                FixtureAction.Close -> return
            }
        }
    }

    private fun response(head: ByteArray, function: Int, offset: Int, quantity: Int): ByteArray {
        val count = quantity.coerceAtLeast(1)
        val pdu = ByteArray(2 + count * 2)
        pdu[0] = function.toByte()
        pdu[1] = (count * 2 and 0xff).toByte()
        repeat(count) { index ->
            val value = offset + index
            pdu[2 + index * 2] = ((value shr 8) and 0xff).toByte()
            pdu[3 + index * 2] = (value and 0xff).toByte()
        }
        return frame(head, pdu)
    }

    /** 事务号与功能码都对，唯独字节数不同：只有三层校验都做完才能把它丢掉。 */
    private fun pollutedFrame(head: ByteArray, function: Int, offset: Int, quantity: Int): ByteArray {
        val pdu = ByteArray(2 + quantity + 2)
        pdu[0] = function.toByte()
        pdu[1] = ((quantity + 2) and 0xff).toByte()
        repeat(quantity) { pdu[2 + it] = (offset + it).toByte() }
        pdu[pdu.size - 2] = 0x7f
        pdu[pdu.size - 1] = 0x7f
        return frame(head, pdu)
    }

    private fun frame(head: ByteArray, pdu: ByteArray): ByteArray {
        val length = pdu.size + 1
        val frame = ByteArray(6 + length)
        frame[0] = head[0]
        frame[1] = head[1]
        frame[4] = ((length shr 8) and 0xff).toByte()
        frame[5] = (length and 0xff).toByte()
        frame[6] = head[6]
        pdu.copyInto(frame, 7)
        return frame
    }

    override fun close() {
        server.close()
        worker.join(1000)
    }
}

/** 读满指定字节数；只有对端关闭（-1）才返回 null。 */
internal fun InputStream.readFully(size: Int): ByteArray? {
    val buffer = ByteArray(size)
    var offset = 0
    while (offset < size) {
        val count = read(buffer, offset, size - offset)
        if (count < 0) return null
        offset += count
    }
    return buffer
}
