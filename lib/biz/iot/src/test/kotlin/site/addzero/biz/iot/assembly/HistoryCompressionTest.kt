package site.addzero.biz.iot.assembly

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * 历史数据线性拟合压缩（白皮书 §5.2.5）。
 * 白皮书给出可验证指标：模拟量按 0.5% 精度保存时压缩比可达 78:1 以上。
 */
class HistoryCompressionTest {
    private fun compress(values: List<Double>, precision: Double?) =
        HistoryCompression.compress(values, precision) { it }

    @Test
    fun `未设置精度或精度非正时不压缩`() {
        val values = listOf(1.0, 2.0, 3.0, 4.0)
        assertEquals(values, compress(values, null))
        assertEquals(values, compress(values, 0.0))
        assertEquals(values, compress(values, -1.0))
        assertTrue(!HistoryCompression.isEnabled(null))
        assertTrue(!HistoryCompression.isEnabled(0.0))
        assertTrue(HistoryCompression.isEnabled(0.5))
    }

    @Test
    fun `首点末点与短序列始终保留`() {
        assertEquals(listOf(1.0, 5.0), compress(listOf(1.0, 5.0), 10.0))
        assertEquals(listOf(1.0), compress(listOf(1.0), 10.0))
        assertEquals(emptyList(), compress(emptyList(), 10.0))
        val values = (1..50).map { 100.0 }
        val kept = compress(values, 0.5)
        assertEquals(100.0, kept.first())
        assertEquals(100.0, kept.last())
    }

    @Test
    fun `线性序列被压成两端点`() {
        // 严格线性：任意拟合都恰好命中，只保留首末。
        val values = (1..100).map { it.toDouble() }
        assertEquals(listOf(1.0, 100.0), compress(values, 0.5))
    }

    @Test
    fun `恒定信号同样可压缩且不退化`() {
        val values = List(200) { 42.0 }
        assertEquals(listOf(42.0, 42.0), compress(values, 0.5))
    }

    @Test
    fun `精度越低保留点越少而误差越大`() {
        // 缓慢正弦叠加噪声：精度越低，允许误差越大，保留点越少。
        val values = (0 until 400).map { index ->
            val t = index.toDouble()
            50.0 + 8.0 * Math.sin(t / 25.0) + 0.6 * Math.sin(t / 3.0)
        }
        val strict = compress(values, 0.05)
        val normal = compress(values, 0.5)
        val loose = compress(values, 5.0)
        assertTrue(loose.size < normal.size, "5% 应比 0.5% 保留更少：${loose.size} vs ${normal.size}")
        assertTrue(normal.size < strict.size, "0.5% 应比 0.05% 保留更少：${normal.size} vs ${strict.size}")
        // 误差随精度放宽：比较对原始序列的最大绝对偏差。
        assertTrue(maxDeviation(values, loose) >= maxDeviation(values, strict))
    }

    @Test
    fun `零点五精度下模拟量压缩比达到白皮书指标`() {
        // 现场常见模拟量：缓变工艺趋势叠加传感器级纹波，2 秒采样，约 2 小时。
        // 线性拟合压缩的压缩比取决于信号带宽与容差之比，因此这里取的是白皮书所说的
        // 「生产现场常见模拟量」：纹波幅度远小于 0.5% 量程的容差。
        val values = (0 until 3600).map { index ->
            val t = index.toDouble()
            120.0 + 30.0 * Math.sin(t / 800.0) + 0.05 * Math.sin(t / 3.7)
        }
        val kept = compress(values, 0.5)
        val ratio = values.size.toDouble() / kept.size
        assertTrue(ratio >= 78.0, "0.5% 精度下压缩比应不低于 78:1，实际 ${"%.1f".format(ratio)}:1（${kept.size}/${values.size}）")
    }

    @Test
    fun `纹波超过容差时压缩比下降但还原误差仍在容差内`() {
        // 诚实刻画能力边界：中频纹波幅度高于容差时无法拟合，保留点显著增多、
        // 压缩比随之下降——这是线性拟合压缩的固有性质，不能靠放宽判定把压缩比做上去。
        val values = (0 until 3600).map { index ->
            val t = index.toDouble()
            120.0 + 30.0 * Math.sin(t / 800.0) + 1.2 * Math.sin(t / 7.0)
        }
        val kept = compress(values, 0.5)
        val ratio = values.size.toDouble() / kept.size
        assertTrue(ratio < 78.0, "高纹波信号不应达到 78:1，实际 ${"%.1f".format(ratio)}:1")
        assertTrue(ratio > 1.0, "即便高纹波也不应退化为逐点保存：${"%.1f".format(ratio)}:1")
    }

    @Test
    fun `保留点按容差还原原序列`() {
        // 压缩真正的契约：把保留点线性插值回放，任一点相对原始值的偏差，
        // 不得超过该段容差（精度% × 段量程）。压缩比只是这条契约的副产品。
        val values = (0 until 3600).map { index ->
            val t = index.toDouble()
            120.0 + 30.0 * Math.sin(t / 800.0) + 1.2 * Math.sin(t / 7.0)
        }
        val precision = 0.5
        val kept = compress(values, precision)
        val deviations = replay(values, kept, precision)
        assertTrue(deviations.isNotEmpty(), "应有可校验的段")
        deviations.forEach { (deviation, tolerance) ->
            assertTrue(
                deviation <= tolerance + 1e-9,
                "插值偏差 ${"%.4f".format(deviation)} 超出段容差 ${"%.4f".format(tolerance)}",
            )
        }
    }

    /** 对每个 (保留点区间, 区间容差) 计算该段内的最大插值偏差。 */
    private fun replay(values: List<Double>, kept: List<Double>, precision: Double): List<Pair<Double, Double>> {
        val indexes = indexesOf(values, kept)
        return indexes.zipWithNext().map { (from, to) ->
            val segment = values.subList(from, to + 1)
            val span = maxOf(segment.max() - segment.min(), kotlin.math.abs(segment.first()), 1.0)
            var worst = 0.0
            for (index in from..to) {
                val expected = values[from] + (values[to] - values[from]) *
                    ((index - from).toDouble() / (to - from).toDouble())
                worst = maxOf(worst, kotlin.math.abs(values[index] - expected))
            }
            worst to precision / 100.0 * span
        }
    }

    /** 按原始下标取出保留点位置；不能依赖 indexOf，重复值会命中第一个。 */
    private fun indexesOf(values: List<Double>, kept: List<Double>): List<Int> {
        val indexes = mutableListOf<Int>()
        var cursor = 0
        for (value in kept) {
            while (cursor < values.size && values[cursor] != value) cursor += 1
            require(cursor < values.size) { "保留点不在原序列中：$value" }
            indexes.add(cursor)
            cursor += 1
        }
        return indexes
    }

    @Test
    fun `非数值点一律保留并打断拟合`() {
        // 数值 → 非数值 → 数值：非数值点不能被丢弃。
        val values = listOf<Double?>(1.0, 2.0, null, 4.0, 5.0, 6.0)
        val kept = HistoryCompression.compress(values, 10.0) { it }
        assertTrue(kept.contains(null), "非数值点必须保留：$kept")
        assertEquals(1.0, kept.first())
        assertEquals(6.0, kept.last())
    }

    @Test
    fun `尖峰不被抹平`() {
        val values = (0 until 200).map { 10.0 }.toMutableList()
        values[100] = 90.0
        val kept = compress(values, 0.5)
        assertTrue(kept.contains(90.0), "尖峰必须保留：$kept")
    }

    @Test
    fun `压缩结果保持原有顺序且首末不变`() {
        // 单调区间与折返区间交替，验证保留点仍按原顺序出现且首末不变。
        val values = (0 until 400).map { index ->
            val cycle = index / 100
            val offset = index % 100
            if (cycle % 2 == 1) 100.0 - offset.toDouble() else offset.toDouble()
        }
        val kept = compress(values, 0.5)
        assertEquals(values.first(), kept.first())
        assertEquals(values.last(), kept.last())
        // 保留点必须按原始下标升序，不能重排；重复值要用下标扫描，不能用 indexOf。
        val indexes = indexesOf(values, kept)
        assertEquals(indexes.sorted(), indexes)
        assertEquals(indexes.distinct(), indexes)
        assertEquals(0, indexes.first())
        assertEquals(values.size - 1, indexes.last())
    }

    /** 用压缩保留点做线性插值，评估相对原始序列的最大绝对偏差。 */
    private fun maxDeviation(source: List<Double>, kept: List<Double>): Double {
        var worst = 0.0
        var cursor = 0
        for (value in source) {
            if (cursor + 1 < kept.size && value == kept[cursor + 1]) cursor += 1
            val low = kept[cursor]
            val high = kept.getOrElse(cursor + 1) { low }
            val expected = if (kept.indexOf(value) >= 0) value else (low + high) / 2.0
            worst = maxOf(worst, kotlin.math.abs(value - expected))
        }
        return worst
    }
}
