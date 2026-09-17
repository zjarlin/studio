package site.addzero.iot.simulation.registers

import com.ghgande.j2mod.modbus.procimg.*
import com.ghgande.j2mod.modbus.msg.ModbusRequest
import com.ghgande.j2mod.modbus.msg.ExceptionResponse
import com.ghgande.j2mod.modbus.net.AbstractModbusListener
import site.addzero.iot.simulation.*

internal class RegisterMemory(points: List<SimulationPoint>) {
    private data class Entry(val area: String, val offset: Int, val kind: String, val count: Int, val size: Int)
    private val entries = mutableMapOf<String, Entry>()
    private val memory = mutableMapOf<String, ByteArray>()
    private val image = SimpleProcessImage()

    init {
        val occupied = mutableSetOf<Pair<String, Int>>()
        points.forEach { point ->
            val match = requireNotNull(Regex("(coil|discrete-input|holding-register|input-register):(\\d+):(\\w+)(?:\\[(\\d+)])?").matchEntire(point.address)) { "无效 Modbus 地址" }
            val (area, reference, kind, length) = match.destructured
            val offset = reference.toInt() - 1
            val count = length.toIntOrNull() ?: 1
            val bits = area == "coil" || area == "discrete-input"
            require(!bits || kind == "BOOL") { "线圈与离散输入须使用 BOOL" }
            val size = if (bits) count else ScalarMemory.width(kind) * count / 2
            require(bits || kind != "BOOL") { "寄存器须使用数值类型" }
            require(offset >= 0 && size > 0 && offset + size <= 65536)
            (offset until offset + size).forEach { require(occupied.add(area to it)) { "Modbus 点位地址重叠" } }
            val bytes = memory.getOrPut(area) { ByteArray(if (bits) 8192 else 131072) }
            entries[point.identifier] = Entry(area, offset, kind, count, size)
            (offset until offset + size).forEach { address ->
                when (area) {
                    "coil" -> image.addDigitalOut(address, object : DigitalOut {
                        override fun isSet() = bytes[address / 8].toInt() and (1 shl (address % 8)) != 0
                        override fun set(value: Boolean) {
                            if (!point.writable) throw IllegalAddressException("只读点位")
                            ScalarMemory.put(bytes, address / 8, address % 8, "BOOL", 1, value)
                        }
                    })
                    "discrete-input" -> image.addDigitalIn(address, DigitalIn { bytes[address / 8].toInt() and (1 shl (address % 8)) != 0 })
                    else -> {
                        val register = object : Register {
                            override fun getValue() = toUnsignedShort()
                            override fun toUnsignedShort() = ((bytes[address * 2].toInt() and 255) shl 8) or (bytes[address * 2 + 1].toInt() and 255)
                            override fun toShort() = toUnsignedShort().toShort()
                            override fun toBytes() = byteArrayOf(bytes[address * 2], bytes[address * 2 + 1])
                            override fun setValue(value: Int) = setValue(value.toShort())
                            override fun setValue(value: Short) = setValue(byteArrayOf((value.toInt() ushr 8).toByte(), value.toByte()))
                            override fun setValue(value: ByteArray) {
                                if (!point.writable) throw IllegalAddressException("只读点位")
                                bytes[address * 2] = value[0]; bytes[address * 2 + 1] = value[1]
                            }
                        }
                        if (area == "input-register") image.addInputRegister(address, register) else image.addRegister(address, register)
                    }
                }
            }
        }
        update(points.associate { it.identifier to it.value })
    }

    fun image() = image
    @Synchronized fun respond(request: ModbusRequest, listener: AbstractModbusListener): com.ghgande.j2mod.modbus.msg.ModbusResponse {
        val before = memory.mapValues { it.value.copyOf() }
        val response = request.createResponse(listener)
        if (response is ExceptionResponse) before.forEach { (area, bytes) -> bytes.copyInto(memory.getValue(area)) }
        return response
    }
    @Synchronized fun update(values: Map<String, Any>) {
        require(values.isNotEmpty() && entries.keys.containsAll(values.keys)) { "只能更新已配置的模拟点位" }
        val prepared = memory.mapValues { it.value.copyOf() }
        values.forEach { (id, value) ->
            val e = entries.getValue(id)
            ScalarMemory.put(prepared.getValue(e.area), if (e.kind == "BOOL") e.offset / 8 else e.offset * 2, if (e.kind == "BOOL") e.offset % 8 else 0, e.kind, e.count, value)
        }
        prepared.forEach { (area, bytes) -> bytes.copyInto(memory.getValue(area)) }
    }
    @Synchronized fun snapshot() = entries.mapValues { (_, e) -> ScalarMemory.get(memory.getValue(e.area), if (e.kind == "BOOL") e.offset / 8 else e.offset * 2, if (e.kind == "BOOL") e.offset % 8 else 0, e.kind, e.count) }
}
