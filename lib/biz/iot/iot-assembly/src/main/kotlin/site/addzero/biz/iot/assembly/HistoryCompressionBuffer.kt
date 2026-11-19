package site.addzero.biz.iot.assembly

import kotlin.math.abs

/**
 * 历史数据压缩的在线缓冲（白皮书 §5.2.5）。
 *
 * 线性拟合压缩必须看到「后续」的点才能判断中间点可否丢弃，因此不能采到一个写一个：
 * 每个变量保留自上一个已提交锚点以来的待定点。
 *
 * 提交规则（与 [HistoryCompression] 的批量算法同一判定）：
 * - 若「锚点 → 最新待定点」这条直线仍在容差内覆盖全部待定点，则继续等待更多点；
 * - 一旦直线不再覆盖（某点超差），则直线的上一个合格端点即为本段起点确定的保留点，提交它，
 *   并以它为新锚点重新拟合余下的点；
 * - 待定点数达到 [maxPending] 或距锚点超过 [maxSilenceMillis] 时强制提交，
 *   避免缓变或恒定信号长时间没有历史记录。
 *
 * 只提交段端点：段内中间点已由拟合证明落在容差内，可以丢弃——这正是压缩率的来源。
 * 本类只做纯计算与状态维护，不接触数据库；调用方负责把提交的点写盘。
 */
class HistoryCompressionBuffer<T>(
    private val timestamp: (T) -> Long,
    private val value: (T) -> Double?,
    private val maxPending: Int = DEFAULT_MAX_PENDING,
    private val maxSilenceMillis: Long = DEFAULT_MAX_SILENCE_MILLIS,
) {
    private data class Anchor(val timestampMillis: Long, val value: Double?)

    private val anchors = mutableMapOf<String, Anchor>()
    private val pending = mutableMapOf<String, MutableList<T>>()

    /**
     * 接收一个采样，返回本次应写入历史的点（可能为空）。
     *
     * @param precision 历史保存精度（百分数）；为空或非正数表示不压缩，立即返回该点。
     */
    fun accept(key: String, item: T, precision: Double?): List<T> {
        if (!HistoryCompression.isEnabled(precision)) {
            // 不压缩时不需要缓冲；清掉残留状态，避免精度改回压缩后用到过期锚点。
            forget(key)
            return listOf(item)
        }
        val percent = requireNotNull(precision)
        val anchor = anchors[key]
        if (anchor == null) {
            // 首个点直接落盘并作为锚点，否则重启后无从拟合。
            anchors[key] = Anchor(timestamp(item), value(item))
            return listOf(item)
        }
        val queue = pending.getOrPut(key) { mutableListOf() }
        queue.add(item)
        val committed = mutableListOf<T>()
        while (queue.isNotEmpty()) {
            val best = lastFittingIndex(anchor, queue, percent)
            val forced = queue.size >= maxPending ||
                timestamp(queue.last()) - anchor.timestampMillis >= maxSilenceMillis
            if (!forced && best == queue.lastIndex) {
                // 直线仍在延伸且未触发上限：继续等待。
                break
            }
            val endpoint = queue[best]
            committed.add(endpoint)
            anchors[key] = Anchor(timestamp(endpoint), value(endpoint))
            // best 之前的点已由拟合证明在容差内，丢弃；best 之后重新拟合。
            queue.subList(0, best + 1).clear()
            if (queue.isEmpty()) break
        }
        if (queue.isEmpty()) pending.remove(key)
        return committed
    }

    /** 强制提交所有变量的待定点；用于停止采集或版本切换，确保不丢数据。 */
    fun flush(): List<Pair<String, T>> = flushKeys { true }

    /**
     * 只提交指定装配视图的待定点。调用方用 `viewId` 作 key 前缀，
     * 避免多设备共用一个缓冲实例时把样本写错视图。
     */
    fun flush(viewId: String): List<Pair<String, T>> = flushKeys { it.startsWith("$viewId:") }

    /**
     * 提交静默超过 [maxSilenceMillis] 的待定点。
     *
     * `accept()` 只在来新样本时检查静默上限；设备停发且没有新点时，
     * 需要采集循环主动调用本方法，否则尾部样本会一直留在内存里。
     */
    fun flushExpired(viewId: String, nowMillis: Long): List<Pair<String, T>> = flushKeys { key ->
        if (!key.startsWith("$viewId:")) return@flushKeys false
        val queue = pending[key] ?: return@flushKeys false
        val anchor = anchors[key] ?: return@flushKeys false
        timestamp(queue.last()) - anchor.timestampMillis >= maxSilenceMillis ||
            nowMillis - timestamp(queue.last()) >= maxSilenceMillis
    }

    private fun flushKeys(filter: (String) -> Boolean): List<Pair<String, T>> {
        val result = mutableListOf<Pair<String, T>>()
        for ((key, queue) in pending.toList()) {
            if (!filter(key)) continue
            val endpoint = queue.lastOrNull() ?: continue
            result.add(key to endpoint)
            anchors[key] = Anchor(timestamp(endpoint), value(endpoint))
            pending.remove(key)
        }
        return result
    }

    /** 丢弃某个变量的缓冲（采集配置改版或精度变化时使用）。 */
    fun forget(key: String) {
        anchors.remove(key)
        pending.remove(key)
    }

    /** 返回还能覆盖全部待定点的最大下标：锚点→queue[k] 的直线对所有中间点都在容差内。 */
    private fun lastFittingIndex(anchor: Anchor, queue: List<T>, precision: Double): Int {
        var best = 0
        for (index in 1..queue.lastIndex) {
            if (!fits(anchor, queue, index, precision)) break
            best = index
        }
        return best
    }

    /** 锚点→queue[end] 这条直线是否覆盖 anchor 与 end 之间的全部点。 */
    private fun fits(anchor: Anchor, queue: List<T>, end: Int, precision: Double): Boolean {
        // 非数值端点无法拟合：整段到此为止，由调用方在 end 处提交。
        val anchorValue = anchor.value ?: return false
        val endValue = value(queue[end]) ?: return false
        var lowest = anchorValue
        var highest = anchorValue
        for (index in 0..end) {
            val current = value(queue[index]) ?: return false
            lowest = minOf(lowest, current)
            highest = maxOf(highest, current)
        }
        val span = maxOf(highest - lowest, maxOf(abs(anchorValue), 1.0))
        val tolerance = precision / 100.0 * span
        val spanIndex = (end + 1).toDouble()
        for (index in 0 until end) {
            val current = value(queue[index]) ?: return false
            val expected = anchorValue + (endValue - anchorValue) * ((index + 1).toDouble() / spanIndex)
            if (abs(current - expected) > tolerance) return false
        }
        return true
    }

    companion object {
        /** 待定点上限：超过即强制提交，避免长时间不落盘。 */
        const val DEFAULT_MAX_PENDING = IotWhitepaperDefaults.HISTORY_MAX_PENDING

        /** 距锚点的最长静默时长：超过即强制提交。 */
        const val DEFAULT_MAX_SILENCE_MILLIS = IotWhitepaperDefaults.HISTORY_MAX_SILENCE_MILLIS
    }
}
