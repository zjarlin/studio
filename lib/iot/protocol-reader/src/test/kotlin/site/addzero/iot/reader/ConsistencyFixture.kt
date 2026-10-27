package site.addzero.iot.reader

import java.io.InputStream
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/**
 * 最小 Modbus TCP 从站，用于比对工具自测：输入寄存器 2 返回产品名 0x4149，其余寄存器返回 0；
 * 异常模式下统一回「非法数据地址」。每次连接独立服务，并按请求里的数量整段应答
 * （PLC4X 会把同区连续点位合并成一个请求）。
 */
internal class ConsistencyFixture(private val exception: Boolean = false) : AutoCloseable {
    private val server = ServerSocket(0)
    val port: Int get() = server.localPort
    private val worker = thread(isDaemon = true, name = "consistency-fixture") { acceptLoop() }

    private fun acceptLoop() {
        while (!server.isClosed) {
            try {
                server.accept().use(::serve)
            } catch (_: Exception) {
                // 服务器关闭或客户端提前断开属于正常收尾，继续等待下一次连接
            }
        }
    }

    private fun serve(socket: Socket) {
        val input = socket.getInputStream()
        val output = socket.getOutputStream()
        while (true) {
            val head = input.readFully(7) ?: return
            val request = input.readFully(5) ?: return
            // 事务号必须原样回显：PLC4X 靠它配对应答，固定值会一直等到超时
            output.write(respond(head, request))
            output.flush()
        }
    }

    private fun respond(head: ByteArray, request: ByteArray): ByteArray {
        // 请求 PDU：功能码 + 起始地址(2) + 数量(2)
        val function = request[0]
        val address = ((request[1].toInt() and 0xFF) shl 8) or (request[2].toInt() and 0xFF)
        val quantity = ((request[3].toInt() and 0xFF) shl 8) or (request[4].toInt() and 0xFF)
        val pdu = if (exception) {
            byteArrayOf(function, EXCEPTION_ILLEGAL_DATA_ADDRESS)
        } else {
            // 读寄存器：功能码 + 字节数 + 各寄存器大端值
            val count = quantity.coerceAtLeast(1)
            ByteArray(2 + count * 2).also { bytes ->
                bytes[0] = function
                bytes[1] = (count * 2 and 0xFF).toByte()
                repeat(count) { index ->
                    val value = if ((function.toInt() and 0x7F) == 4 && address + index == 2) 0x4149 else 0
                    bytes[2 + index * 2] = ((value shr 8) and 0xFF).toByte()
                    bytes[3 + index * 2] = (value and 0xFF).toByte()
                }
            }
        }
        // MBAP 长度字段（16 位）= Unit ID(1) + PDU；事务号与 Unit 原样回显
        val length = pdu.size + 1
        val frame = ByteArray(6 + length)
        frame[0] = head[0]
        frame[1] = head[1]
        frame[4] = ((length shr 8) and 0xFF).toByte()
        frame[5] = (length and 0xFF).toByte()
        frame[6] = head[6]
        pdu.copyInto(frame, 7)
        return frame
    }

    override fun close() {
        server.close()
        worker.join(1000)
    }

    private companion object {
        const val EXCEPTION_ILLEGAL_DATA_ADDRESS: Byte = 0x02
    }
}

/** 读满指定字节数；只有对端关闭（-1）才返回 null，读到 0 字节要继续等。 */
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
