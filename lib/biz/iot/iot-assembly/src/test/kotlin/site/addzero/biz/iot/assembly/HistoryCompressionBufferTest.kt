package site.addzero.biz.iot.assembly

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * 历史压缩的在线缓冲（白皮书 §5.2.5）。
 *
 * 线性拟合必须看到后续点才能判断中间点可否丢弃，因此缓冲只提交段端点；
 * 与批量算法 [HistoryCompression] 的判定必须一致，否则在线历史与离线压缩会分叉。
 */
class HistoryCompressionBufferTest {
    private data class Sample(val t: Long, val v: Double?)

    private fun buffer(minPending: Int = 120) =
        HistoryCompressionBuffer<Sample>(
            timestamp = { it.t },
            value = { it.v },
            maxPending = minPending,
        )

    @Test
    fun `未设精度的变量逐点写入`() {
        val buffer = buffer()
        val committed = (0 until 5).flatMap { index -> buffer.accept("temp", Sample(index.toLong(), index.toDouble()), null) }
        assertEquals(5, committed.size)
        assertEquals((0 until 5).map { it.toLong() }, committed.map { it.t })
    }

    @Test
    fun `首个点立即落盘并作为锚点`() {
        val buffer = buffer()
        val first = buffer.accept("temp", Sample(0, 10.0), 0.5)
        assertEquals(listOf(0L), first.map { it.t })
    }

    @Test
    fun `线性序列只提交首末两个端点`() {
        val buffer = buffer()
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("temp", Sample(0, 0.0), 0.5)
        for (index in 1..99) committed += buffer.accept("temp", Sample(index.toLong(), index.toDouble()), 0.5)
        committed += buffer.flush().map { it.second }
        // 严格线性：中间点全部落在直线上，只保留首点与末点。
        assertEquals(listOf(0L, 99L), committed.map { it.t })
    }

    @Test
    fun `恒定信号在不受上限约束时只提交首末两个端点`() {
        // 上限放开，专门验证「恒定信号同样只留端点」这一拟合性质。
        val buffer = buffer(minPending = Int.MAX_VALUE)
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("temp", Sample(0, 5.0), 0.5)
        for (index in 1..500) committed += buffer.accept("temp", Sample(index.toLong(), 5.0), 0.5)
        committed += buffer.flush().map { it.second }
        assertEquals(listOf(0L, 500L), committed.map { it.t })
    }

    @Test
    fun `恒定信号在默认上限下周期性落盘`() {
        // 默认上限 120：恒定信号虽可拟合，也必须周期性落盘，否则长时间没有历史记录。
        val buffer = buffer()
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("temp", Sample(0, 5.0), 0.5)
        for (index in 1..500) committed += buffer.accept("temp", Sample(index.toLong(), 5.0), 0.5)
        committed += buffer.flush().map { it.second }
        assertTrue(committed.size in 4..7, "默认上限下应周期性落盘，实际 ${committed.size}")
        assertEquals(0L, committed.first().t)
        assertEquals(500L, committed.last().t)
    }

    @Test
    fun `超出容差的点被保留`() {
        val buffer = buffer()
        val committed = mutableListOf<Sample>()
        // 平坦段
        committed += buffer.accept("temp", Sample(0, 10.0), 0.5)
        for (index in 1..20) committed += buffer.accept("temp", Sample(index.toLong(), 10.0), 0.5)
        // 明显跳变
        committed += buffer.accept("temp", Sample(21, 500.0), 0.5)
        committed += buffer.accept("temp", Sample(22, 500.0), 0.5)
        committed += buffer.flush().map { it.second }
        assertTrue(committed.any { it.v == 500.0 }, "跳变必须保留：$committed")
        assertTrue(committed.size < 24, "仍应丢弃段内中间点：${committed.size}")
    }

    @Test
    fun `待定点数达到上限时强制提交避免长时间不落盘`() {
        val buffer = buffer(minPending = 10)
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("temp", Sample(0, 5.0), 0.5)
        // 恒定信号理论上只有首末点，但上限必须让它周期性落盘。
        for (index in 1..50) committed += buffer.accept("temp", Sample(index.toLong(), 5.0), 0.5)
        assertTrue(committed.size >= 4, "超过上限应多次提交，实际 ${committed.size}")
        assertTrue(committed.map { it.t }.zipWithNext().all { (a, b) -> a < b }, "提交顺序必须按时间递增")
    }

    @Test
    fun `非数值点被保留并作为新锚点`() {
        val buffer = buffer()
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("mode", Sample(0, 1.0), 0.5)
        for (index in 1..3) committed += buffer.accept("mode", Sample(index.toLong(), 1.0), 0.5)
        // 量变为非数值
        committed += buffer.accept("mode", Sample(4, null), 0.5)
        committed += buffer.accept("mode", Sample(5, 1.0), 0.5)
        committed += buffer.flush().map { it.second }
        assertTrue(committed.any { it.v == null }, "非数值点必须保留：$committed")
    }

    @Test
    fun `同一批多变量互不影响`() {
        val buffer = buffer()
        val committed = mutableListOf<Sample>()
        committed += buffer.accept("a", Sample(0, 0.0), 0.5)
        committed += buffer.accept("b", Sample(0, 100.0), null)
        for (index in 1..9) {
            committed += buffer.accept("a", Sample(index.toLong(), index.toDouble()), 0.5)
            committed += buffer.accept("b", Sample(index.toLong(), 100.0 + index), null)
        }
        committed += buffer.flush().map { it.second }
        // b 未设精度：10 个点全部写入。
        assertEquals(10, committed.count { it.v != null && it.v >= 100.0 })
    }

    @Test
    fun `精度改回不压缩后旧缓冲不生效`() {
        val buffer = buffer()
        buffer.accept("temp", Sample(0, 1.0), 0.5)
        buffer.accept("temp", Sample(1, 1.0), 0.5)
        // 改为不压缩：之后的每个点都必须写入，不能被旧锚点吞掉。
        val after = (2..5).flatMap { index -> buffer.accept("temp", Sample(index.toLong(), 1.0), null) }
        assertEquals(listOf(2L, 3L, 4L, 5L), after.map { it.t })
    }

    @Test
    fun `在线与批量算法判定一致`() {
        val values = (0 until 500).map { index ->
            val t = index.toDouble()
            50.0 + 8.0 * Math.sin(t / 25.0) + 0.6 * Math.sin(t / 3.0)
        }
        val batch = HistoryCompression.compress(values, 0.5) { it }
        val buffer = buffer(minPending = Int.MAX_VALUE)
        val committed = mutableListOf<Double>()
        values.forEachIndexed { index, value ->
            committed += buffer.accept("temp", Sample(index.toLong(), value), 0.5).mapNotNull { it.v }
        }
        committed += buffer.flush().mapNotNull { it.second.v }
        // 两条路径的判定必须一致，否则在线历史与离线压缩会分叉。
        assertEquals(batch.size, committed.size, "在线提交点数应与批量压缩一致")
        assertEquals(batch.first(), committed.first())
        assertEquals(batch.last(), committed.last())
    }

    @Test
    fun `未触发提交时不返回任何点`() {
        val buffer = buffer()
        buffer.accept("temp", Sample(0, 0.0), 0.5)
        val committed = buffer.accept("temp", Sample(1, 1.0), 0.5)
        assertTrue(committed.isEmpty(), "段仍在延伸时不应提交：$committed")
    }

    @Test
    fun `forget 丢弃缓冲后重新从首点开始`() {
        val buffer = buffer()
        buffer.accept("temp", Sample(0, 0.0), 0.5)
        buffer.accept("temp", Sample(1, 1.0), 0.5)
        buffer.forget("temp")
        val after = buffer.accept("temp", Sample(2, 2.0), 0.5)
        assertEquals(listOf(2L), after.map { it.t })
        assertFalse(buffer.flush().any { it.first == "temp" && it.second.t < 2L })
    }
}
