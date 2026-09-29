package site.addzero.iot.simulation.memory

import com.sun.jna.Pointer
import site.addzero.iot.simulation.*

internal class MemoryImage(points: List<SimulationPoint>) {
    data class Area(val code: Int, val block: Int)
    private data class Entry(val area: Area, val offset: Int, val bit: Int, val kind: String, val count: Int)
    val areas = mutableMapOf<Area, ByteArray>()
    private val entries = mutableMapOf<String, Entry>()
    private val writable = mutableSetOf<Pair<Area, Int>>()

    init {
        val occupied = mutableSetOf<Pair<Area, Int>>()
        points.forEach { point ->
            val m = requireNotNull(Regex("%(?:DB(\\d+)\\.DB[XBWDL]?|([MIQ])[XBWDL]?)(\\d+)(?:\\.(\\d))?:(\\w+)(?:\\[(\\d+)])?").matchEntire(point.address)) { "无效 S7 点位地址" }
            val (db, zone, start, bitText, kind, countText) = m.destructured
            val area = Area(if (db.isNotEmpty()) 5 else when (zone) { "I" -> 0; "Q" -> 1; else -> 2 }, db.toIntOrNull() ?: 0)
            val offset = start.toInt(); val bit = bitText.toIntOrNull() ?: 0; val count = countText.toIntOrNull() ?: 1
            require(bit in 0..7 && (kind == "BOOL" || bit == 0) && count in 1..500)
            val size = if (kind == "BOOL") (bit + count + 7) / 8 else ScalarMemory.width(kind) * count
            require(offset >= 0 && offset + size <= 65536)
            val positions = if (kind == "BOOL") offset * 8 + bit until offset * 8 + bit + count else offset * 8 until (offset + size) * 8
            positions.forEach { position ->
                require(occupied.add(area to position)) { "S7 点位内存重叠" }
                if (point.writable) writable += area to position
            }
            areas[area] = (areas[area] ?: ByteArray(0)).copyOf(maxOf(areas[area]?.size ?: 0, offset + size))
            entries[point.identifier] = Entry(area, offset, bit, kind, count)
        }
        update(points.associate { it.identifier to it.value })
    }

    @Synchronized fun transfer(operation: Int, tag: Pointer, data: Pointer): Int {
        val code = when (tag.getInt(0)) { 0x81 -> 0; 0x82 -> 1; 0x83 -> 2; 0x84 -> 5; else -> return 1 }
        val area = Area(code, if (code == 5) tag.getInt(4) else 0)
        val bytes = areas[area] ?: return 1
        val start = tag.getInt(8); val size = tag.getInt(12); val wordLength = tag.getInt(16)
        val bits = wordLength == 1
        val width = when (wordLength) { 1, 2, 3 -> 1; 4, 5 -> 2; 6, 7, 8 -> 4; else -> return 1 }
        val first = if (bits) start else start * 8
        val count = if (bits) size else size * width * 8
        if (size < 1 || first < 0 || first.toLong() + count > bytes.size * 8L) return 1
        if (operation == 1 && (first until first + count).any { area to it !in writable }) return 1
        if (bits) {
            repeat(size) { i ->
                val index = (start + i) / 8; val bit = (start + i) % 8
                if (operation == 1) ScalarMemory.put(bytes, index, bit, "BOOL", 1, data.getByte(i.toLong()).toInt() != 0)
                else data.setByte(i.toLong(), bytes[index]) // Snap7 按原位偏移取值，不能提前掩码。
            }
        } else if (operation == 1) data.read(0, bytes, start, size * width)
        else data.write(0, bytes, start, size * width)
        return 0
    }
    @Synchronized fun update(values: Map<String, Any>) {
        require(values.isNotEmpty() && entries.keys.containsAll(values.keys)) { "只能更新已配置的模拟点位" }
        val next = areas.mapValues { it.value.copyOf() }
        values.forEach { (id, value) -> val e = entries.getValue(id); ScalarMemory.put(next.getValue(e.area), e.offset, e.bit, e.kind, e.count, value) }
        next.forEach { (area, bytes) -> bytes.copyInto(areas.getValue(area)) }
    }
    @Synchronized fun snapshot() = entries.mapValues { (_, e) -> ScalarMemory.get(areas.getValue(e.area), e.offset, e.bit, e.kind, e.count) }
}
