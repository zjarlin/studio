import { describe, expect, test } from 'bun:test'
import { HistoryCompressionBuffer } from '../runtime/history-compression-buffer.ts'
import { compressHistory } from '../runtime/history-compression.ts'
import { HISTORY_MAX_PENDING, HISTORY_MAX_SILENCE_MILLIS } from '../runtime/whitepaper-defaults.ts'

/**
 * 历史压缩的**在线**缓冲（白皮书 §5.2.5）。
 *
 * 线性拟合必须看到后续点才能判断中间点可否丢弃，所以采集不能「采一个写一个」。
 * 这里最关键的一条是最后那个「在线与批量一致」：缓冲是自己维护待定队列的，
 * 与批量算法的判定只要有一处偏差，在线历史与离线压缩就会分叉 ——
 * 同一条曲线，实时看到的与事后导出的不一样，而且两边都不报错。
 */
interface Sample {
  readonly t: number
  readonly v: number | null
}

function buffer(options: { maxPending?: number; maxSilenceMillis?: number; now?: () => number } = {}) {
  return new HistoryCompressionBuffer<Sample>({
    timestamp: (sample) => sample.t,
    value: (sample) => sample.v,
    ...options,
  })
}

describe('HistoryCompressionBuffer', () => {
  test('未设精度的变量逐点写入', () => {
    const target = buffer()
    const committed: Sample[] = []
    for (let index = 0; index < 5; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: index }, null))
    }
    expect(committed.map((sample) => sample.t)).toEqual([0, 1, 2, 3, 4])
  })

  test('首个点立即落盘并作为锚点', () => {
    const target = buffer()
    // 首个点必须立刻写：否则设备刚接入时历史表是空的，重启后也无从拟合。
    expect(target.accept('temp', { t: 0, v: 10 }, 0.5).map((sample) => sample.t)).toEqual([0])
  })

  test('线性序列只提交首末两个端点', () => {
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 0 }, 0.5))
    for (let index = 1; index <= 99; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: index }, 0.5))
    }
    committed.push(...target.flush().map(([, sample]) => sample))
    expect(committed.map((sample) => sample.t)).toEqual([0, 99])
  })

  test('恒定信号在不受上限约束时只提交首末两个端点', () => {
    // 上限放开，专门验证「恒定信号同样只留端点」这一拟合性质。
    const target = buffer({ maxPending: Number.MAX_SAFE_INTEGER })
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 5 }, 0.5))
    for (let index = 1; index <= 500; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5))
    }
    committed.push(...target.flush().map(([, sample]) => sample))
    expect(committed.map((sample) => sample.t)).toEqual([0, 500])
  })

  test('恒定信号在默认上限下周期性落盘', () => {
    // 默认上限 120：恒定信号虽可拟合，也必须周期性落盘，否则长时间没有历史记录，
    // 运维打开曲线看到的是「2 小时前一个点、现在一个点」——能拟合但不可用。
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 5 }, 0.5))
    for (let index = 1; index <= 500; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5))
    }
    committed.push(...target.flush().map(([, sample]) => sample))
    expect(committed.length).toBeGreaterThanOrEqual(4)
    expect(committed.length).toBeLessThanOrEqual(7)
    expect(committed[0]?.t).toBe(0)
    expect(committed[committed.length - 1]?.t).toBe(500)
  })

  test('超出容差的点被保留', () => {
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 10 }, 0.5))
    for (let index = 1; index <= 20; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 10 }, 0.5))
    }
    committed.push(...target.accept('temp', { t: 21, v: 500 }, 0.5))
    committed.push(...target.accept('temp', { t: 22, v: 500 }, 0.5))
    committed.push(...target.flush().map(([, sample]) => sample))
    expect(committed.some((sample) => sample.v === 500)).toBe(true)
    // 平坦段里的中间点仍应被丢弃，否则跳变一来就退化成逐点保存。
    expect(committed.length).toBeLessThan(24)
  })

  test('待定点数达到上限时强制提交避免长时间不落盘', () => {
    const target = buffer({ maxPending: 10 })
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 5 }, 0.5))
    for (let index = 1; index <= 50; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5))
    }
    expect(committed.length).toBeGreaterThanOrEqual(4)
    const times = committed.map((sample) => sample.t)
    for (let index = 1; index < times.length; index += 1) {
      expect(times[index] as number).toBeGreaterThan(times[index - 1] as number)
    }
  })

  test('静默超时强制提交尾部待定点', () => {
    // 设备停发后不会再来新样本，`accept()` 的静默判定也就再没有机会执行；
    // 必须由采集循环主动 `flushExpired()`，否则尾部样本永远留在内存里、
    // 进程一重启就丢 —— 而丢的恰好是设备离线前的最后一段。
    let now = 0
    const target = buffer({ maxSilenceMillis: 1_000, now: () => now })
    target.accept('view-1:temp', { t: 0, v: 1 }, 0.5)
    target.accept('view-1:temp', { t: 10, v: 1 }, 0.5)
    target.accept('view-1:temp', { t: 20, v: 1 }, 0.5)
    // 距锚点与最后一个待定点都还不到 1 秒：不该提交。
    now = 500
    expect(target.flushExpired('view-1', now)).toEqual([])
    now = 5_000
    const expired = target.flushExpired('view-1', now)
    expect(expired.map(([key, sample]) => [key, sample.t])).toEqual([['view-1:temp', 20]])
    // 提交后待定队列已清空，同一批不会再被提交第二次。
    expect(target.flushExpired('view-1', now)).toEqual([])
  })

  test('静默超时只提交指定装配视图', () => {
    // 一个 worker 里所有设备共用一个缓冲实例，key 带视图前缀。
    // 少这个前缀，A 设备的尾部样本会被当成 B 设备的写进历史表。
    const target = buffer({ maxSilenceMillis: 1_000, now: () => 100_000 })
    target.accept('view-1:temp', { t: 0, v: 1 }, 0.5)
    target.accept('view-1:temp', { t: 1, v: 1 }, 0.5)
    target.accept('view-2:temp', { t: 0, v: 1 }, 0.5)
    target.accept('view-2:temp', { t: 1, v: 1 }, 0.5)
    expect(target.flushExpired('view-1', 100_000).map(([key]) => key)).toEqual(['view-1:temp'])
    expect(target.flushView('view-2').map(([key]) => key)).toEqual(['view-2:temp'])
  })

  test('非数值点被保留并作为新锚点', () => {
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('mode', { t: 0, v: 1 }, 0.5))
    for (let index = 1; index <= 3; index += 1) {
      committed.push(...target.accept('mode', { t: index, v: 1 }, 0.5))
    }
    committed.push(...target.accept('mode', { t: 4, v: null }, 0.5))
    committed.push(...target.accept('mode', { t: 5, v: 1 }, 0.5))
    committed.push(...target.flush().map(([, sample]) => sample))
    expect(committed.some((sample) => sample.v === null)).toBe(true)
  })

  test('非数值锚点不能继续外推', () => {
    // 非数值点成为锚点后，`fits()` 必须直接判否：它没有数值，任何「期望值」都是编的。
    // 少了这个特判（比如改成 `return true`），一条含 null 的长序列会被整条压成
    // `[首点, null, 末点]` —— 中间所有数值点静默丢失，而且不报任何错。
    const target = buffer({ maxPending: Number.MAX_SAFE_INTEGER })
    const values: (number | null)[] = [-47, 5, -95, null, -87, null, -39, 3, 56, -27, 73, -95, -99, 80, null, 51, -52, -35]
    const committed: Sample[] = []
    values.forEach((value, index) => {
      committed.push(...target.accept('k', { t: index * 1_000, v: value }, 50))
    })
    committed.push(...target.flush().map(([, sample]) => sample))
    // 50% 精度下这段抖动剧烈，几乎每点都超差：18 点里 16 点保留（只压掉 t=7 的 3）。
    // 关键是**不能**退化成 `[-47, null, -35]` —— 那正是去掉 null 特判后的样子。
    expect(committed.map((sample) => sample.v))
      .toEqual([-47, 5, -95, null, -87, null, -39, 56, -27, 73, -99, 80, null, 51, -52, -35])
    expect(committed.length).toBeGreaterThan(8)
  })

  test('同一批多变量互不影响', () => {
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('a', { t: 0, v: 0 }, 0.5))
    committed.push(...target.accept('b', { t: 0, v: 100 }, null))
    for (let index = 1; index <= 9; index += 1) {
      committed.push(...target.accept('a', { t: index, v: index }, 0.5))
      committed.push(...target.accept('b', { t: index, v: 100 + index }, null))
    }
    committed.push(...target.flush().map(([, sample]) => sample))
    // b 未设精度：10 个点全部写入；a 走压缩。
    expect(committed.filter((sample) => (sample.v ?? 0) >= 100).length).toBe(10)
  })

  test('上限到达时按 maxPending 精确落盘，不是多等一个点', () => {
    // 守着 `queue.length >= maxPending` 里的等号。写成 `>` 时整条落盘节奏会漂：
    // 恒定信号在 maxPending=10 下本该落 [0,10,20,30,40,50]，写成 `>` 会变成
    // [0,11,22,33,44,50] —— 每段多攒一个点，长期看历史密度与设计值不符，
    // 而点数总量仍在「合理范围」内，只断言「落盘若干次」根本发现不了。
    const target = buffer({ maxPending: 10 })
    const committed: number[] = []
    committed.push(...target.accept('temp', { t: 0, v: 5 }, 0.5).map((sample) => sample.t))
    for (let index = 1; index <= 50; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5).map((sample) => sample.t))
    }
    committed.push(...target.flush().map(([, sample]) => sample.t))
    expect(committed).toEqual([0, 10, 20, 30, 40, 50])
  })

  test('flush 之后继续采集，从 flush 的末点接着拟合', () => {
    // flush 不推进锚点时，下一段拟合会拿 flush 之前的旧锚点去外推，
    // 于是 flush 后的头几个点被误判为「已在容差内」而丢掉 —— 或反过来多交一个点。
    // 这个错误只在「flush 之后还在采集」时才出现：停机时 flush 一次是正常的，
    // 但**装配改版**时 flush 完要接着采，那正是这条用例的场景。
    //
    // 构造：线性段 t=0..2（flush 交出末点 t=2），随后继续线性 t=3..6。
    // 锚点若推进到 (2,2)，后续从 2 起拟合，只交出末点 6。
    // 锚点若还停在 (0,0)，(3,3) 这个点会先被交出来（它的位置在旧基线看来还不成直线）。
    const target = buffer({ maxPending: Number.MAX_SAFE_INTEGER })
    target.accept('k', { t: 0, v: 0 }, 0.5)
    target.accept('k', { t: 1, v: 1 }, 0.5)
    target.accept('k', { t: 2, v: 2 }, 0.5)
    expect(target.flush().map(([, sample]) => sample.t)).toEqual([2])
    const after: number[] = []
    for (let index = 3; index <= 6; index += 1) {
      after.push(...target.accept('k', { t: index, v: index }, 0.5).map((sample) => sample.t))
    }
    after.push(...target.flush().map(([, sample]) => sample.t))
    expect(after).toEqual([6])
  })

  test('精度改回不压缩后旧缓冲不生效', () => {
    const target = buffer()
    target.accept('temp', { t: 0, v: 1 }, 0.5)
    target.accept('temp', { t: 1, v: 1 }, 0.5)
    // 改为不压缩：之后的每个点都必须写入，不能被旧锚点吞掉。
    const after: Sample[] = []
    for (let index = 2; index <= 5; index += 1) {
      after.push(...target.accept('temp', { t: index, v: 1 }, null))
    }
    expect(after.map((sample) => sample.t)).toEqual([2, 3, 4, 5])
  })

  test('在线与批量算法判定一致', () => {
    const values = Array.from({ length: 500 }, (_, index) => 50 + 8 * Math.sin(index / 25) + 0.6 * Math.sin(index / 3))
    const batch = compressHistory(values, 0.5, (value) => value)
    const target = buffer({ maxPending: Number.MAX_SAFE_INTEGER })
    const committed: number[] = []
    values.forEach((value, index) => {
      committed.push(...target.accept('temp', { t: index, v: value }, 0.5).map((sample) => sample.v as number))
    })
    committed.push(...target.flush().map(([, sample]) => sample.v as number))
    // 两条路径的判定必须一致，否则在线历史与离线压缩会分叉。
    expect(committed.length).toBe(batch.length)
    expect(committed[0]).toBe(batch[0])
    expect(committed[committed.length - 1]).toBe(batch[batch.length - 1])
  })

  test('未触发提交时不返回任何点', () => {
    const target = buffer()
    target.accept('temp', { t: 0, v: 0 }, 0.5)
    // 段仍在延伸：这里返回点就意味着中间点被写进了历史表，压缩率会归零。
    expect(target.accept('temp', { t: 1, v: 1 }, 0.5)).toEqual([])
    expect(target.pendingCount('temp')).toBe(1)
  })

  test('forget 丢弃缓冲后重新从首点开始', () => {
    const target = buffer()
    target.accept('temp', { t: 0, v: 0 }, 0.5)
    target.accept('temp', { t: 1, v: 1 }, 0.5)
    target.forget('temp')
    expect(target.accept('temp', { t: 2, v: 2 }, 0.5).map((sample) => sample.t)).toEqual([2])
    // 旧锚点与待定点都已清掉：flush 不该再吐出 t < 2 的点。
    expect(target.flush().filter(([key, sample]) => key === 'temp' && sample.t < 2)).toEqual([])
  })

  test('强制提交换锚点后，静默判定按新锚点算', () => {
    // 这是「每轮从 map 重读锚点」唯一可观测的差异点（见实现文件头差异 1）。
    //
    // 静默条件是 `timestamp(last) - anchor.timestampMillis >= maxSilenceMillis`。
    // 一次 submit 里换过锚点之后，若仍用旧锚点（Kotlin 那份实现的局部 `val`），
    // 这个差会算得更长、更早触发强制提交 —— 同一段缓变信号会多出几个端点。
    //
    // 序列取自随机搜索里一处真实分歧，时间戳按**毫秒**推进（每点 1000ms），
    // 静默上限 2000ms —— 刻度必须和阈值同量级，否则静默规则根本触发不了，
    // 这条用例会两个版本都绿（假绿）。
    //
    // 差异：用旧锚点算时，历史里会多出 t=2。它在换锚点后的那一轮已由拟合证明
    // 落在容差内，不该被静默规则挤出来。
    const target = buffer({ maxSilenceMillis: 2_000 })
    const values = [-1, 885, 784, -118, -505, -148, 445, -240, 97, -37, -296, 38, 579, 735]
    const committed: number[] = []
    values.forEach((value, index) => {
      committed.push(...target.accept('k', { t: index * 1_000, v: value }, 50).map((sample) => sample.t / 1_000))
    })
    committed.push(...target.flush().map(([, sample]) => sample.t / 1_000))
    expect(committed).toEqual([0, 1, 3, 4, 6, 7, 8, 10, 12, 13])
  })

  test('白皮书缺省值就是缓冲的缺省值', () => {
    // 三处引用同一份常量：缓冲缺省、采集运行时、前端表单缺省值。
    // 常量漂移的症状是「后端按 120 点压缩、前端说 500 点」，两边都觉得自己对。
    expect(HISTORY_MAX_PENDING).toBe(120)
    expect(HISTORY_MAX_SILENCE_MILLIS).toBe(300_000)
    const target = buffer()
    const committed: Sample[] = []
    committed.push(...target.accept('temp', { t: 0, v: 5 }, 0.5))
    // 恰好 120 个待定点开始强制提交；119 个还不提交。
    for (let index = 1; index < HISTORY_MAX_PENDING; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5))
    }
    expect(committed.length).toBe(1)
    for (let index = HISTORY_MAX_PENDING; index <= HISTORY_MAX_PENDING + 5; index += 1) {
      committed.push(...target.accept('temp', { t: index, v: 5 }, 0.5))
    }
    expect(committed.length).toBeGreaterThan(1)
  })
})
