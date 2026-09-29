package site.addzero.iot.simulation.memory

import com.sun.jna.Memory
import com.sun.jna.Pointer
import com.sun.jna.ptr.PointerByReference
import com.sun.jna.ptr.ShortByReference
import site.addzero.iot.simulation.*

internal class MemoryDevice private constructor(private val config: SimulationConfiguration) : RunningSimulation() {
    private val image = MemoryImage(config.points)
    private val library = NativeServer.instance
    private val server = PointerByReference(library.Srv_Create())
    private val buffers = mutableListOf<Memory>()
    private val callback = object : NativeServer.AccessCallback {
        override fun invoke(user: Pointer?, sender: Int, operation: Int, tag: Pointer, data: Pointer): Int =
            try { image.transfer(operation, tag, data) } catch (_: Throwable) { 1 }
    }
    override var connectionString = ""; private set

    private fun open() {
        image.areas.forEach { (area, bytes) ->
            val buffer = Memory(bytes.size.toLong()).also { buffers += it }
            checkCode(library.Srv_RegisterArea(server.value, area.code, area.block, buffer, bytes.size))
        }
        checkCode(library.Srv_SetRWAreaCallback(server.value, callback, null))
        val port = config.availablePort()
        checkCode(library.Srv_SetParam(server.value, 1, ShortByReference(port.toShort())))
        checkCode(library.Srv_StartTo(server.value, config.host))
        connectionString = config.endpoint(port)
        running = true
    }
    private fun checkCode(code: Int) { check(code == 0) { "Snap7 服务端操作失败：0x${code.toString(16)}" } }
    override suspend fun update(values: Map<String, Any>) { checkRunning(); image.update(values) }
    override suspend fun snapshot(): Map<String, Any> { checkRunning(); return image.snapshot() }
    override suspend fun stop() {
        running = false
        if (server.value != null) { library.Srv_Stop(server.value); library.Srv_Destroy(server) }
        buffers.forEach { it.close() }; buffers.clear()
    }
    companion object {
        suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice {
            val device = MemoryDevice(configuration)
            try { device.open(); return device } catch (error: Throwable) { device.stop(); throw error }
        }
    }
}
