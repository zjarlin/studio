package site.addzero.iot.simulation.registers

import com.ghgande.j2mod.modbus.io.ModbusASCIITransport
import com.ghgande.j2mod.modbus.net.AbstractSerialConnection
import java.net.Socket
import java.net.SocketTimeoutException

/** 将 TCP 字节流交给 j2mod 的 ASCII 编解码器，不处理 Modbus 报文。 */
internal class SocketSerialConnection(private val socket: Socket) : AbstractSerialConnection() {
    private val transport = ModbusASCIITransport().also { it.setCommPort(this) }
    override fun open() = Unit
    override fun close() = socket.close()
    override fun isOpen() = !socket.isClosed
    override fun getModbusTransport() = transport
    override fun readBytes(buffer: ByteArray, count: Int): Int = try { socket.getInputStream().readNBytes(buffer, 0, count) } catch (_: SocketTimeoutException) { 0 }
    override fun writeBytes(buffer: ByteArray, count: Int): Int { socket.getOutputStream().write(buffer, 0, count); return count }
    override fun bytesAvailable() = socket.getInputStream().available()
    override fun getBaudRate() = 115200
    override fun getNumDataBits() = 8
    override fun getNumStopBits() = ONE_STOP_BIT
    override fun getParity() = NO_PARITY
    override fun getPortName() = socket.remoteSocketAddress.toString()
    override fun getDescriptivePortName() = portName
    override fun setComPortTimeouts(mode: Int, read: Int, write: Int) { socket.soTimeout = read }
    override fun getTimeout() = socket.soTimeout
    override fun setTimeout(timeout: Int) { socket.soTimeout = timeout }
    override fun getCommPorts() = emptySet<String>()
}
