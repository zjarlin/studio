package site.addzero.biz.iot.assembly

import kotlin.math.abs

/**
 * 历史数据线性拟合压缩（白皮书 §5.2.5）。
 *
 * 保存精度按百分数表示，可为每个变量单独设置：精度越低压缩率越高、误差越大。
 *
 * 判定方式（线性拟合）：用首末两端的连线近似一段历史数据，段内中间点相对该连线的
 * 偏差不超过容差即可丢弃。一旦某点超差，则回退到它的前一个点作为本段末端并保留，
 * 再以该点为新段起点继续。首点与末点始终保留，保证回放与统计的端点不丢。
 *
 * 容差 = 精度% × 本段量程；量程取「段内最大最小之差」「段首值绝对值」「1.0」三者最大值。
 * 前两项让容差随信号幅值缩放，第三者保证恒定或恒零信号同样可压缩，而不是退化为逐点保存。
 */
object HistoryCompression {
    /** 精度为空或非正数表示不压缩，逐点保存。 */
    fun isEnabled(precision: Double?): Boolean = precision != null && precision > 0.0

    /**
     * 压缩一条按时间升序排列的序列。
     *
     * @param precision 保存精度（百分数，例如 0.5 表示 0.5%）。
     * @param value 取点数值；返回 null 表示该点不是数值，非数值点一律保留。
     * @return 保留的点；长度不大于 2 或未启用压缩时原样返回。
     */
    fun <T> compress(samples: List<T>, precision: Double?, value: (T) -> Double?): List<T> {
        if (!isEnabled(precision) || samples.size <= 2) return samples
        val numbers = samples.map(value)
        val percent = requireNotNull(precision)
        val keep = MutableList(samples.size) { false }
        keep[0] = true
        keep[samples.size - 1] = true
        var anchor = 0
        while (anchor < samples.size - 1) {
            val anchorValue = numbers[anchor]
            if (anchorValue == null) {
                // 非数值点不参与拟合：保留它并作为新段起点。
                keep[anchor] = true
                anchor += 1
                continue
            }
            var end = anchor + 1
            var lastGood = anchor + 1
            while (end < samples.size) {
                if (numbers[end] == null) {
                    // 段内出现非数值点：本段到此为止，保留非数值点并重开。
                    break
                }
                if (!fits(numbers, anchor, end, anchorValue, percent)) break
                lastGood = end
                end += 1
            }
            // 本段末端保留：压缩时丢弃的是段内中间点。
            keep[lastGood] = true
            anchor = lastGood
        }
        return samples.filterIndexed { index, _ -> keep[index] }
    }

    /** 检查 anchor→end 这条直线是否足以代表段内所有点（含端点本身）。 */
    private fun fits(
        numbers: List<Double?>,
        anchor: Int,
        end: Int,
        anchorValue: Double,
        percent: Double,
    ): Boolean {
        val endValue = numbers[end] ?: return false
        var min = anchorValue
        var max = anchorValue
        for (index in anchor..end) {
            val current = numbers[index] ?: continue
            min = minOf(min, current)
            max = maxOf(max, current)
        }
        val span = maxOf(max - min, maxOf(abs(anchorValue), 1.0))
        val tolerance = percent / 100.0 * span
        val spanIndex = (end - anchor).toDouble()
        for (index in (anchor + 1) until end) {
            val current = numbers[index] ?: return false
            val expected = anchorValue + (endValue - anchorValue) * ((index - anchor).toDouble() / spanIndex)
            if (abs(current - expected) > tolerance) return false
        }
        return true
    }
}
