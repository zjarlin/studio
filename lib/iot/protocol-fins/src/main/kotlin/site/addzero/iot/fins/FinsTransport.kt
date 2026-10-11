package site.addzero.iot.fins

import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.nio.channels.DatagramChannel
import java.nio.channels.SocketChannel
import kotlin.math.max

internal data class FinsNodes(val source: Int, val destination: Int)

internal interface FinsTransport : Closeable {
    fun initialize(): FinsNodes
    fun exchange(request: ByteArray): ByteArray
}

internal class TcpFinsTransport(private val settings: FinsSettings) : FinsTransport {
    // 由通道创建的阻塞套接字支持中断关闭，使协程取消能够释放等待。
    private val socket = SocketChannel.open().socket()
    private lateinit var input: DataInputStream

    override fun initialize(): FinsNodes {
        socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
        socket.soTimeout = settings.timeoutMillis.toInt()
        socket.tcpNoDelay = true
        input = DataInputStream(socket.getInputStream())
        send(0, ByteBuffer.allocate(4).putInt(settings.sourceNode).array())
        val response = receive(1)
        protocolCheck(response.size == 8, "FINS/TCP 节点协商长度错误")
        val data = ByteBuffer.wrap(response)
        val nodes = FinsNodes(data.int, data.int)
        protocolCheck(nodes.source in 1..254 && nodes.destination in 1..254 && nodes.source != nodes.destination,
            "FINS/TCP 返回无效节点号")
        protocolCheck(settings.sourceNode == 0 || settings.sourceNode == nodes.source, "FINS/TCP 源节点协商不匹配")
        protocolCheck(settings.destinationNode == null || settings.destinationNode == nodes.destination,
            "目标节点与 FINS/TCP 服务端不匹配；当前不支持跨网络路由")
        return nodes
    }

    override fun exchange(request: ByteArray): ByteArray {
        send(2, request)
        return receive(2)
    }

    private fun send(command: Int, payload: ByteArray) {
        val packet = ByteBuffer.allocate(16 + payload.size)
            .putInt(0x46494e53).putInt(8 + payload.size).putInt(command).putInt(0).put(payload).array()
        socket.getOutputStream().write(packet)
    }

    private fun receive(command: Int): ByteArray {
        protocolCheck(input.readInt() == 0x46494e53, "FINS/TCP 帧标识错误")
        val length = input.readInt()
        protocolCheck(length in 8..4096, "FINS/TCP 帧长度超出范围")
        val body = ByteArray(length)
        input.readFully(body)
        val data = ByteBuffer.wrap(body)
        protocolCheck(data.int == command, "FINS/TCP 命令不匹配")
        val error = data.int
        protocolCheck(error == 0, "FINS/TCP 服务端拒绝请求，错误码 0x${error.toString(16)}")
        return body.copyOfRange(8, body.size)
    }

    override fun close() = socket.close()
}

internal class UdpFinsTransport(private val settings: FinsSettings) : FinsTransport {
    private val socket = DatagramChannel.open().socket()

    override fun initialize(): FinsNodes {
        socket.bind(InetSocketAddress(0))
        socket.connect(InetSocketAddress(settings.host, settings.port))
        return FinsNodes(settings.sourceNode, requireNotNull(settings.destinationNode))
    }

    override fun exchange(request: ByteArray): ByteArray {
        socket.send(DatagramPacket(request, request.size))
        val deadline = System.nanoTime() + settings.timeoutMillis * 1_000_000
        while (true) {
            val remaining = deadline - System.nanoTime()
            if (remaining <= 0) {
                throw SocketTimeoutException("FINS/UDP 等待响应超时")
            }
            socket.soTimeout = max(1, (remaining / 1_000_000).toInt())
            val response = DatagramPacket(ByteArray(4097), 4097)
            socket.receive(response)
            protocolCheck(response.length in 14..4096, "FINS/UDP 响应长度超出范围")
            // 只消费本次请求的响应，丢弃同一设备延迟到达的旧事务。
            if (response.data[9] == request[9]) {
                return response.data.copyOf(response.length)
            }
        }
    }

    override fun close() = socket.close()
}

internal fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException(message)
    }
}
