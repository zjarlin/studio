import { describe, expect, test } from 'bun:test'
import { compressHistory, isCompressionEnabled } from '../runtime/history-compression.ts'

/**
 * 历史数据线性拟合压缩（白皮书 §5.2.5）。
 *
 * 白皮书给出一个**可验证的指标**：模拟量按 0.5% 精度保存时压缩比可达 78:1 以上。
 * 这条用例保留着，因为「压缩」这类算法最容易做成「看起来在压、其实丢了曲线」——
 * 只要放宽判定，压缩比想多高有多高。所以同一个文件里还必须有反方向的用例：
 * 保留点按容差还原（误差契约）、尖峰不被抹平、非数值点一律保留。
 *
 * 判定只依赖数值，因此这里用 `identity` 取值器直接压缩 `number[]`；
 * 带时间戳/质量码的真实样本由 `history-compression-buffer.test.ts` 覆盖。
 */
const identity = (value: number): number => value

/** 缓慢正弦叠加高频纹波：现场常见的缓变工艺趋势 + 传感器级噪声，400 点。 */
function slowTrend(length = 400): number[] {
  return Array.from({ length }, (_, index) => 50 + 8 * Math.sin(index / 25) + 0.6 * Math.sin(index / 3))
}

/** 按原始下标取出保留点位置；不能用 `indexOf`，重复值会命中第一个。 */
function indexesOf(values: readonly number[], kept: readonly number[]): number[] {
  const indexes: number[] = []
  let cursor = 0
  for (const value of kept) {
    while (cursor < values.length && values[cursor] !== value) cursor += 1
    if (cursor >= values.length) throw new Error(`保留点不在原序列中：${value}`)
    indexes.push(cursor)
    cursor += 1
  }
  return indexes
}

interface SegmentFit {
  readonly deviation: number
  readonly tolerance: number
}

/**
 * 用相邻保留点连直线回放，算出每一段的最大插值偏差与该段容差。
 *
 * 段容差的算法必须和实现里的一致（`精度% × max(段内极差, 段首值绝对值, 1.0)`），
 * 否则这条用例只是在验证「我的公式等于我的公式」。这里故意**重写**一遍而不是
 * 从实现里导出：如果实现改了容差口径，回放契约应当跟着变红，而不是自动跟随。
 */
function replay(values: readonly number[], kept: readonly number[], precision: number): SegmentFit[] {
  const indexes = indexesOf(values, kept)
  const segments: SegmentFit[] = []
  for (let cursor = 0; cursor + 1 < indexes.length; cursor += 1) {
    const from = indexes[cursor] as number
    const to = indexes[cursor + 1] as number
    let lowest = values[from] as number
    let highest = values[from] as number
    for (let index = from; index <= to; index += 1) {
      const current = values[index] as number
      if (current < lowest) lowest = current
      if (current > highest) highest = current
    }
    const span = Math.max(highest - lowest, Math.abs(values[from] as number), 1)
    let worst = 0
    for (let index = from; index <= to; index += 1) {
      const expected = (values[from] as number)
        + ((values[to] as number) - (values[from] as number)) * ((index - from) / (to - from))
      worst = Math.max(worst, Math.abs((values[index] as number) - expected))
    }
    segments.push({ deviation: worst, tolerance: (precision / 100) * span })
  }
  return segments
}

describe('compressHistory', () => {
  test('未设精度或精度非正时不压缩，原样返回同一条序列', () => {
    const values = [1, 2, 3, 4]
    expect(isCompressionEnabled(null)).toBe(false)
    expect(isCompressionEnabled(undefined)).toBe(false)
    expect(isCompressionEnabled(0)).toBe(false)
    expect(isCompressionEnabled(-1)).toBe(false)
    expect(isCompressionEnabled(Number.NaN)).toBe(false)
    expect(isCompressionEnabled(Number.POSITIVE_INFINITY)).toBe(false)
    expect(isCompressionEnabled(0.5)).toBe(true)

    // 不只是「内容相等」：未启用时不许复制。调用方把结果直接往下传，
    // 复制一份在大批量历史查询上是纯浪费。
    for (const precision of [null, undefined, 0, -1]) {
      expect(compressHistory(values, precision, identity)).toBe(values)
    }
  })

  test('首点末点与短序列始终保留', () => {
    expect(compressHistory([1, 5], 10, identity)).toEqual([1, 5])
    expect(compressHistory([1], 10, identity)).toEqual([1])
    expect(compressHistory([], 10, identity)).toEqual([])
    const flat = Array.from({ length: 50 }, () => 100)
    const kept = compressHistory(flat, 0.5, identity)
    expect(kept[0]).toBe(100)
    expect(kept[kept.length - 1]).toBe(100)
  })

  test('线性序列被压成两端点', () => {
    // 严格线性：任意两点连线都恰好命中中间点，只保留首末。
    const values = Array.from({ length: 100 }, (_, index) => index + 1)
    expect(compressHistory(values, 0.5, identity)).toEqual([1, 100])
  })

  test('恒定信号同样可压缩且不退化', () => {
    const values = Array.from({ length: 200 }, () => 42)
    expect(compressHistory(values, 0.5, identity)).toEqual([42, 42])
    const zeros = Array.from({ length: 200 }, () => 0)
    expect(compressHistory(zeros, 0.5, identity)).toEqual([0, 0])
    // 顺带说明一条容易被误读的因果关系：恒定信号能压**不是**靠容差公式里的
    // `Math.max(..., 1.0)` 第三项 —— 它的偏差恰好是 0，容差为 0 也满足 `0 <= 0`。
    // 第三项救的是下面那条用例里的「零点附近抖动」。
  })

  test('量程远小于 1 的零点抖动也会被压缩', () => {
    // 守着容差公式里的 `Math.max(..., 1.0)` 第三项 —— 单独一条用例，因为这条
    // 才是它真正救的场景（而不是恒定信号）。
    //
    // 现场典型：差压变送器、流量计在小流量时贴着零点波动，幅度只有满量程的千分之几。
    // 没有绝对下限时，容差是 `0.5% × 0.004 = 0.00002`，几乎每点都超差：
    // 200 点全保留，压缩率 1:1，「已开启压缩」形同虚设。
    // 有下限时容差是 `0.5% × 1 = 0.005`，同样一条纹波压成两点。
    const wiggle = Array.from({ length: 200 }, (_, index) => 0.002 * Math.sin(index / 3))
    expect(compressHistory(wiggle, 0.5, identity)).toEqual([wiggle[0] as number, wiggle[199] as number])
    // 抖动放大 20 倍（±0.04）就该明显压不动了：`0.04 × 2 = 0.08` 的量程让容差涨到
    // `0.5% × 0.08 = 0.0004`，只剩 `1.0` 兜底那一份（实测 46 点，而 ±0.002 时是 2 点）。
    // 这条反向断言让用例不至于变成「只要带 1.0 就无脑压」的假绿。
    const bigger = Array.from({ length: 200 }, (_, index) => 0.04 * Math.sin(index / 3))
    expect(compressHistory(bigger, 0.5, identity).length).toBeGreaterThan(40)
  })

  test('精度越低保留点越少而误差越大', () => {
    const values = slowTrend()
    const strict = compressHistory(values, 0.05, identity)
    const normal = compressHistory(values, 0.5, identity)
    const loose = compressHistory(values, 5, identity)
    expect(loose.length).toBeLessThan(normal.length)
    expect(normal.length).toBeLessThan(strict.length)

    // 误差随精度放宽：比较对原始序列的最大绝对偏差。
    const worst = (kept: readonly number[], precision: number): number =>
      Math.max(...replay(values, kept, precision).map((segment) => segment.deviation))
    expect(worst(loose, 5)).toBeGreaterThanOrEqual(worst(strict, 0.05))
  })

  test('零点五精度下模拟量压缩比达到白皮书指标', () => {
    // 现场常见模拟量：缓变工艺趋势叠加传感器级纹波，2 秒采样约 2 小时。
    // 线性拟合压缩的压缩比取决于信号带宽与容差之比，所以这里取的是白皮书所说的
    // 「生产现场常见模拟量」：纹波幅度远小于 0.5% 量程的容差。
    const values = Array.from({ length: 3600 }, (_, index) => 120 + 30 * Math.sin(index / 800) + 0.05 * Math.sin(index / 3.7))
    const kept = compressHistory(values, 0.5, identity)
    const ratio = values.length / kept.length
    expect(ratio).toBeGreaterThanOrEqual(78)
  })

  test('纹波超过容差时压缩比下降但还原误差仍在容差内', () => {
    // 诚实刻画能力边界：中频纹波幅度高于容差时无法拟合，保留点显著增多、
    // 压缩比随之下降 —— 这是线性拟合压缩的固有性质，不能靠放宽判定把压缩比做上去。
    const values = Array.from({ length: 3600 }, (_, index) => 120 + 30 * Math.sin(index / 800) + 1.2 * Math.sin(index / 7))
    const kept = compressHistory(values, 0.5, identity)
    const ratio = values.length / kept.length
    expect(ratio).toBeLessThan(78)
    expect(ratio).toBeGreaterThan(1)
    // 压缩比掉了，误差契约不能跟着掉。
    for (const segment of replay(values, kept, 0.5)) {
      expect(segment.deviation).toBeLessThanOrEqual(segment.tolerance + 1e-9)
    }
  })

  test('保留点按容差还原原序列', () => {
    // 压缩真正的契约：把保留点线性插值回放，任一点相对原始值的偏差不得超过该段容差
    // （精度% × 段量程）。压缩比只是这条契约的副产品。
    const values = Array.from({ length: 3600 }, (_, index) => 120 + 30 * Math.sin(index / 800) + 1.2 * Math.sin(index / 7))
    const kept = compressHistory(values, 0.5, identity)
    const segments = replay(values, kept, 0.5)
    expect(segments.length).toBeGreaterThan(0)
    for (const segment of segments) {
      expect(segment.deviation).toBeLessThanOrEqual(segment.tolerance + 1e-9)
    }
  })

  test('非数值点一律保留并打断拟合', () => {
    // 数值 → 非数值 → 数值：非数值点不能被丢掉，也不能被当作 0 参与拟合。
    const values: (number | null)[] = [1, 2, null, 4, 5, 6]
    const kept = compressHistory(values, 10, (value) => value)
    expect(kept).toContain(null)
    expect(kept[0]).toBe(1)
    expect(kept[kept.length - 1]).toBe(6)

    // 光断言「包含 null」是不够的（换一个实现照样能通过）。这里钉住**精确**结果：
    // null 是硬边界 —— 拟合推进到它时 `fits()` 直接失败，于是本段末端停在它前一个点。
    // `[1, 2, null, 4, 5, 6]` 在 10% 精度下因此得到 `[1, 2, null, 6]`：
    // 前半段 1→2 是段端点（1 是首点、2 是「撞上 null 前的最后合格点」都保留），
    // 后半段 4、5 被 6 的直线压掉。
    expect(kept).toEqual([1, 2, null, 6])
    // 更细的一条：null 两侧若各自是严格线性序列，null 必须是唯一的分界，
    // 两侧都各自压成端点 —— 说明 null 没有被「跳过」而只是被保留。
    const split: (number | null)[] = [0, 1, 2, 3, null, 10, 20, 30]
    expect(compressHistory(split, 50, (value) => value)).toEqual([0, 3, null, 30])
  })

  test('尖峰不被抹平', () => {
    // 单点尖峰是报警与联锁的证据，压缩把它抹掉比不压缩更糟。
    const values: number[] = Array.from({ length: 200 }, () => 10)
    values[100] = 90
    const kept = compressHistory(values, 0.5, identity)
    expect(kept).toContain(90)
  })

  test('压缩结果保持原有顺序且首末不变', () => {
    // 单调区间与折返区间交替：验证保留点仍按原顺序出现、不重排、不重复。
    const values = Array.from({ length: 400 }, (_, index) => {
      const cycle = Math.floor(index / 100)
      const offset = index % 100
      return cycle % 2 === 1 ? 100 - offset : offset
    })
    const kept = compressHistory(values, 0.5, identity)
    expect(kept[0]).toBe(values[0] as number)
    expect(kept[kept.length - 1]).toBe(values[values.length - 1] as number)
    const indexes = indexesOf(values, kept)
    expect(indexes).toEqual([...indexes].sort((left, right) => left - right))
    expect(new Set(indexes).size).toBe(indexes.length)
    expect(indexes[0]).toBe(0)
    expect(indexes[indexes.length - 1]).toBe(values.length - 1)
  })
})
