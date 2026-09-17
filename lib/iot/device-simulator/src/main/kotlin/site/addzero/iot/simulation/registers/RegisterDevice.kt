package site.addzero.iot.simulation.registers

import com.ghgande.j2mod.modbus.Modbus
import com.ghgande.j2mod.modbus.ModbusIOException
import com.ghgande.j2mod.modbus.io.*
import com.ghgande.j2mod.modbus.net.*
import com.ghgande.j2mod.modbus.util.SerialParameters
import site.addzero.iot.simulation.*
import site.addzero.iot.simulation.serial.SerialPorts
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

internal class RegisterDevice private constructor(private val config: SimulationConfiguration) : RunningSimulation() {
    private val memory = RegisterMemory(config.points)
    private val executor = Executors.newVirtualThreadPerTaskExecutor()
    private val transports = ConcurrentHashMap.newKeySet<AbstractModbusTransport>()
    private var socket: ServerSocket? = null
    private var ports: SerialPorts? = null
    override var connectionString = ""; private set
    private val listener = object : AbstractModbusListener() {
        override fun run() = Unit
        override fun stop() = Unit
        override fun getProcessImage(unitId: Int) = if (unitId == config.unitId) memory.image() else null
    }

    private suspend fun open(options: SimulatorRuntimeOptions) {
        if (config.transport == "serial") {
            val pair = SerialPorts(config.serial).also { ports = it }
            pair.start(options)
            val settings = config.serial
            val parameters = SerialParameters().apply {
                portName = pair.server; baudRate = settings.baudRate; databits = settings.dataBits
                setStopbits(settings.stopBits.toString()); setParity(settings.parity)
                encoding = if (config.protocol == "modbus-ascii") "ascii" else "rtu"
                isEcho = false
            }
            val serial = SerialConnection(parameters)
            try { serial.open() } catch (error: Throwable) { serial.close(); throw error }
            val transport = serial.modbusTransport
            transport.setTimeout(200)
            transports += transport
            connectionString = "${config.protocol}:serial://${pair.client}?default-unit-identifier=${config.unitId}&serial.baud-rate=${settings.baudRate}&serial.data-bits=${settings.dataBits}&serial.stop-bits=${settings.stopBits}&serial.parity=${settings.parity}"
            running = true
            executor.submit { serve(transport, true) }
        } else {
            val server = ServerSocket(config.port, 32, InetAddress.getByName(config.host)).also { socket = it }
            connectionString = config.endpoint(server.localPort)
            running = true
            executor.submit {
                while (running) {
                    val incoming = try { server.accept() } catch (_: java.io.IOException) { break }
                    if (!running) { incoming.close(); break }
                    val transport = when (config.protocol) {
                        "modbus-ascii" -> SocketSerialConnection(incoming).modbusTransport
                        "modbus-rtu" -> ModbusRTUTCPTransport(incoming)
                        else -> ModbusTCPTransport(incoming)
                    }
                    transport.setTimeout(5000)
                    transports += transport
                    executor.submit { serve(transport, false) }
                }
            }
        }
    }

    private fun serve(transport: AbstractModbusTransport, serial: Boolean) {
        try {
            while (running) {
                try {
                    val request = transport.readRequest(listener) ?: continue
                    val response = if (request.unitID != config.unitId) request.createExceptionResponse(Modbus.ILLEGAL_ADDRESS_EXCEPTION)
                        else memory.respond(request, listener)
                    transport.writeResponse(response)
                } catch (error: ModbusIOException) {
                    if (!serial || error.isEOF) break
                }
            }
        } finally { runCatching { transport.close() }; transports -= transport }
    }

    override suspend fun update(values: Map<String, Any>) { checkRunning(); memory.update(values) }
    override suspend fun snapshot(): Map<String, Any> { checkRunning(); return memory.snapshot() }
    override suspend fun stop() {
        running = false
        socket?.close()
        transports.forEach { runCatching { it.close() } }
        executor.shutdownNow()
        executor.awaitTermination(5, java.util.concurrent.TimeUnit.SECONDS)
        ports?.close()
    }

    companion object {
        suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice {
            val device = RegisterDevice(configuration)
            try { device.open(options); return device } catch (error: Throwable) { device.stop(); throw error }
        }
    }
}
