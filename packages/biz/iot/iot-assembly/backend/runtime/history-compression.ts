/**
 * 历史数据线性拟合压缩（白皮书 §5.2.5），对应 Kotlin `HistoryCompression`。
 *
 * 保存精度按**百分数**表示，可为每个变量单独设置：精度越低压缩率越高、误差越大。
 *
 * ## 判定方式
 *
 * 用首末两端的连线近似一段历史数据，段内中间点相对该连线的偏差不超过容差即可丢弃。
 * 一旦某点超差，则回退到它的前一个点作为本段末端并保留，再以该点为新段起点继续。
 * **首点与末点始终保留**，保证回放与统计的端点不丢。
 *
 * 容差 = 精度% × 本段量程；量程取「段内最大最小之差」「段首值绝对值」「1.0」三者
 * 最大值。前两项让容差随信号幅值缩放，第三项保证**贴着零点的小幅波动**不被逐点保存。
 *
 * 第三项常被误读成「恒定信号要靠它才能压缩」——实测不是：恒定信号（含恒为 `0`）
 * 的偏差恰好是 `0`，容差是 `0` 也满足 `0 ≤ 0`，去掉第三项一样压成两点。
 * 它真正救的是量程远小于 1 的**零点附近抖动**：`±0.002` 的差压/流量纹波，
 * 没有绝对值下限时容差是 `0.5% × 0.004 = 0.00002`，几乎每点都超差 —— 实测
 * 200 点全留；有下限时容差是 `0.5% × 1 = 0.005`，压成 2 点。
 * 现场这类「零点漂移」的模拟量很常见，所以这一项不是可删的保险。
 */

/** 精度为空或非正数表示不压缩，逐点保存。 */
export function isCompressionEnabled(precision: number | null | undefined): precision is number {
  return typeof precision === 'number' && Number.isFinite(precision) && precision > 0
}

/**
 * 压缩一条**按时间升序**排列的序列。
 *
 * @param samples 按时间升序的采样。
 * @param precision 保存精度（百分数，例如 `0.5` 表示 0.5%）。
 * @param value 取点数值；返回 `null` 表示该点不是数值，**非数值点一律保留**。
 * @returns 保留的点；长度不大于 2 或未启用压缩时原样返回（同一个数组引用）。
 */
export function compressHistory<T>(
  samples: readonly T[],
  precision: number | null | undefined,
  value: (sample: T) => number | null,
): readonly T[] {
  if (!isCompressionEnabled(precision) || samples.length <= 2) return samples
  const numbers = samples.map(value)
  const keep = new Array<boolean>(samples.length).fill(false)
  keep[0] = true
  keep[samples.length - 1] = true
  let anchor = 0
  while (anchor < samples.length - 1) {
    const anchorValue = numbers[anchor] ?? null
    if (anchorValue === null) {
      // 非数值点不参与拟合：保留它并作为新段起点。
      keep[anchor] = true
      anchor += 1
      continue
    }
    let end = anchor + 1
    let lastGood = anchor + 1
    while (end < samples.length) {
      if (numbers[end] === null) {
        // 段内出现非数值点：本段到此为止，保留非数值点并重开。
        break
      }
      if (!fits(numbers, anchor, end, anchorValue, precision)) break
      lastGood = end
      end += 1
    }
    // 本段末端保留：压缩时丢弃的是段内中间点。
    keep[lastGood] = true
    anchor = lastGood
  }
  return samples.filter((_, index) => keep[index] === true)
}

/** 检查 `anchor→end` 这条直线是否足以代表段内所有点（含端点本身）。 */
function fits(
  numbers: readonly (number | null)[],
  anchor: number,
  end: number,
  anchorValue: number,
  percent: number,
): boolean {
  const endValue = numbers[end]
  if (endValue === null || endValue === undefined) return false
  let minimum = anchorValue
  let maximum = anchorValue
  for (let index = anchor; index <= end; index += 1) {
    const current = numbers[index]
    if (current === null || current === undefined) continue
    if (current < minimum) minimum = current
    if (current > maximum) maximum = current
  }
  // 第三项 `1.0` 不是防除零（这里没有任何除法会因它而坏），而是给「量程远小于 1」的
  // 信号一个绝对容差下限 —— 零点附近的差压/流量纹波靠它才压得动。见文件头。
  const span = Math.max(maximum - minimum, Math.abs(anchorValue), 1)
  const tolerance = (percent / 100) * span
  const spanIndex = end - anchor
  for (let index = anchor + 1; index < end; index += 1) {
    const current = numbers[index]
    if (current === null || current === undefined) return false
    const expected = anchorValue + (endValue - anchorValue) * ((index - anchor) / spanIndex)
    if (Math.abs(current - expected) > tolerance) return false
  }
  return true
}
