import { describe, expect, test } from 'bun:test'
import type {
  ComputedInputValue,
  ComputedPointDefinition,
  ComputedPointKind,
  ComputedPointState,
} from '../../shared/computed-point.ts'
import type { ComputedExpression } from '../../shared/computed-point.ts'
import { evaluateComputedPoints, projectIntegral, projectWindow } from '../service/computed-evaluation.ts'

/**
 * 计算点位求值编排（纯函数）。
 *
 * 三类语义的核心判据都在这里，而且全部是「错了也不会报错」的那种：
 * 累计值多算一段、窗口多点一次、坏点算出了漂亮数字 —— 页面上都好看，只有对着
 * 数字核对才发现。所以每个用例都断言**具体数值或具体质量**，不断言「非空」。
 */
const INTERVAL = 5_000
const HOUR = 3_600_000
const T0 = 1_700_000_000_000

function definition(overrides: Partial<ComputedPointDefinition> & { readonly expression: ComputedExpression }): ComputedPointDefinition {
  const kind: ComputedPointKind = overrides.kind ?? 'INSTANT'
  return {
    id: 'p1',
    nodeId: 'node-1',
    deviceId: 'dev-1',
    key: 'result',
    title: '测试点',
    kind,
    ...overrides,
    inputs: overrides.inputs ?? collect(overrides.expression),
  } as ComputedPointDefinition
}

/** 与共享实现同口径的输入展开（这里独立写一遍，避免用例跟着实现一起错）。 */
function collect(expression: ComputedExpression): readonly string[] {
  switch (expression.op) {
    case 'POINT':
      return [expression.key]
    case 'NUMBER':
    case 'NULL':
      return []
    case 'ADD':
    case 'SUB':
    case 'MUL':
    case 'DIV':
      return [...new Set([...collect(expression.left), ...collect(expression.right)])]
    case 'NEG':
      return collect(expression.value)
    case 'CALL':
      return [...new Set(expression.args.flatMap((argument) => collect(argument)))]
  }
}

function input(value: number | null, quality = 'OK', sourceTimeMillis: number | null = T0): ComputedInputValue {
  return { value, quality, sourceTimeMillis }
}

describe('INSTANT：对当前值求值', () => {
  const expression: ComputedExpression = {
    op: 'MUL',
    left: { op: 'DIV', left: { op: 'POINT', key: 'flow' }, right: { op: 'POINT', key: 'power' } },
    right: { op: 'NUMBER', value: 100 },
  }

  test('两个输入都新鲜时按公式出数，并做精度收口', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression, precision: 1 })],
      latest: new Map([['flow', input(10)], ['power', input(30)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples).toHaveLength(1)
    expect(result.samples[0]?.value).toBe(33.3)
    expect(result.samples[0]?.quality).toBe('OK')
    // 样本的键与 propertyId 决定它落在哪一行：键是事实码，id 是最新值表主键。
    expect(result.samples[0]?.key).toBe('result')
    expect(result.samples[0]?.propertyId).toBe('p1')
  })

  test('输入缺失 → WAITING + 空值，不拿 0 顶上', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression })],
      latest: new Map([['flow', input(10)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.value).toBeNull()
    expect(result.samples[0]?.quality).toBe('WAITING')
    expect(result.notes[0]).toContain('power')
  })

  test('质量取最差：一个 BAD 输入让输出也是 BAD', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression })],
      latest: new Map([['flow', input(10, 'BAD')], ['power', input(30)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.quality).toBe('BAD')
    expect(result.samples[0]?.value).toBeNull()
  })

  test('输入过旧 → STALE（阈值默认 3 个采集周期）', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression })],
      latest: new Map([
        ['flow', input(10, 'OK', T0 - INTERVAL * 10)],
        ['power', input(30)],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.quality).toBe('STALE')
    expect(result.samples[0]?.value).toBeNull()
  })

  /**
   * 线上症状：设备明明在报数，worker 每 5 秒打一行「点位 … 已过期（超过 30 秒没有新值）」。
   *
   * 原因是过期判据只按**求值节拍**算（5 秒 × 3 = 30 秒），而源测点 60 秒才采一次：
   * 每个采集周期的后半段必然判过期。判据要跟源周期走。
   */
  test('源测点 60 秒一采时，45 秒前的值不算过期', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression, precision: 1 })],
      latest: new Map([
        ['flow', input(10, 'OK', T0 - 45_000)],
        ['power', input(30, 'OK', T0 - 45_000)],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
      sourceIntervalMillis: 60_000,
    })
    expect(result.samples[0]?.quality).toBe('OK')
    expect(result.samples[0]?.value).toBe(33.3)
  })

  test('同一个 45 秒旧值：没有源周期线索时仍判过期（下限 30 秒不变）', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression })],
      latest: new Map([
        ['flow', input(10, 'OK', T0 - 45_000)],
        ['power', input(30, 'OK', T0 - 45_000)],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.quality).toBe('STALE')
    expect(result.samples[0]?.value).toBeNull()
  })

  test('显式 staleMillis 压过源周期推算', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression, staleMillis: 10_000 })],
      latest: new Map([
        ['flow', input(10, 'OK', T0 - 45_000)],
        ['power', input(30, 'OK', T0 - 45_000)],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
      sourceIntervalMillis: 60_000,
    })
    expect(result.samples[0]?.quality).toBe('STALE')
    expect(result.notes[0]).toContain('10 秒没有新值')
  })

  /**
   * 线上症状（测试环境，设备 1000000000000995）：源测点每 5 秒刷「正常」，计算点却
   * 一直 `STALE` + 空值，错误详情「点位 … 已过期（超过 30 秒没有新值）」。
   *
   * 原因是判据只看 `source_time`，而 Modbus/TCP 不给设备时间戳，那一列恒为 `null`——
   * 于是「没有源时间」被当成了「永远过期」。入库时刻（`sampled_at`）才是这时的依据。
   */
  test('设备不给源时间戳时改用入库时刻判新鲜度', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression, precision: 1 })],
      latest: new Map([
        // 源时间空、但这一行 1 秒前刚入库：算新鲜
        ['flow', { value: 10, quality: 'OK', sourceTimeMillis: null, sampledAtMillis: T0 - 1_000 }],
        ['power', { value: 30, quality: 'OK', sourceTimeMillis: null, sampledAtMillis: T0 - 1_000 }],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.quality).toBe('OK')
    expect(result.samples[0]?.value).toBe(33.3)
    expect(result.notes).toEqual([])
  })

  test('源时间与入库时间都没有时才判过期', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression })],
      latest: new Map([
        ['flow', { value: 10, quality: 'OK', sourceTimeMillis: null, sampledAtMillis: null }],
        ['power', { value: 30, quality: 'OK', sourceTimeMillis: null, sampledAtMillis: null }],
      ]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.quality).toBe('STALE')
    expect(result.samples[0]?.value).toBeNull()
  })
})

describe('INTEGRAL：按真实 Δt 累计', () => {
  const expression: ComputedExpression = { op: 'POINT', key: 'rate' }
  const def = definition({ key: 'total', kind: 'INTEGRAL', expression, rateWindowSeconds: 3600, precision: 3 })

  test('首轮只建立基准并把已知累计值发出去', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(36)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.value).toBe(0)
    expect(result.states[0]?.accumulator).toBe(0)
    expect(result.states[0]?.lastSourceMillis).toBe(T0)
  })

  test('36 m³/h 跑 5 秒 = 0.05 m³，累计值持续累加', () => {
    const first = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(36)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    const second = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(36, 'OK', T0 + INTERVAL)]]),
      states: new Map(first.states.map((state) => [state.pointId, state])),
      nowMillis: T0 + INTERVAL,
      intervalMillis: INTERVAL,
    })
    expect(second.samples[0]?.value).toBeCloseTo(0.05, 6)
    const third = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(36, 'OK', T0 + INTERVAL * 2)]]),
      states: new Map(second.states.map((state) => [state.pointId, state])),
      nowMillis: T0 + INTERVAL * 2,
      intervalMillis: INTERVAL,
    })
    expect(third.samples[0]?.value).toBeCloseTo(0.1, 6)
  })

  test('间隔超过上限不积分，质量标 BAD（不猜、不插值）', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(36, 'OK', T0 + 120_000)]]),
      states: new Map([['p1', {
        pointId: 'p1',
        accumulator: 12,
        lastSourceMillis: T0,
        windowStartMillis: null,
        windowBaseline: null,
        windowEmittedMillis: null,
      }]]),
      nowMillis: T0 + 120_000,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.value).toBe(12)
    expect(result.samples[0]?.quality).toBe('BAD')
    // 基准推到当前，恢复后不会把整段空档按一个速率补进去。
    expect(result.states[0]?.lastSourceMillis).toBe(T0 + 120_000)
  })

  test('输入掉线时累计值不变，质量跟着降级', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['rate', input(null, 'WAITING')]]),
      states: new Map([['p1', {
        pointId: 'p1',
        accumulator: 7.5,
        lastSourceMillis: T0,
        windowStartMillis: null,
        windowBaseline: null,
        windowEmittedMillis: null,
      }]]),
      nowMillis: T0 + INTERVAL,
      intervalMillis: INTERVAL,
    })
    expect(result.samples[0]?.value).toBe(7.5)
    expect(result.samples[0]?.quality).toBe('WAITING')
  })
})

describe('WINDOW：窗口结束才产点', () => {
  const expression: ComputedExpression = { op: 'DIV', left: { op: 'POINT', key: 'energy' }, right: { op: 'POINT', key: 'flow' } }
  const def = definition({ key: 'unitEnergy', kind: 'WINDOW', expression, windowSeconds: 3600, precision: 3 })
  /** 窗口起点对齐到整点边界：窗口语义只在边界产点，基线必须落在边界上。 */
  const W0 = Math.floor(T0 / HOUR) * HOUR

  test('第一次见到只记基线，不产点；窗口未结束也不产点', () => {
    const first = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['energy', input(1000, 'OK', W0)], ['flow', input(500, 'OK', W0)]]),
      states: new Map(),
      nowMillis: W0,
      intervalMillis: INTERVAL,
    })
    expect(first.samples).toHaveLength(0)
    expect(first.states[0]?.windowStartMillis).toBe(W0)
    expect(first.states[0]?.windowBaseline).toEqual({ energy: 1000, flow: 500 })

    const middle = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([['energy', input(1100, 'OK', W0 + HOUR / 2)], ['flow', input(540, 'OK', W0 + HOUR / 2)]]),
      states: new Map(first.states.map((state) => [state.pointId, state])),
      nowMillis: W0 + HOUR / 2,
      intervalMillis: INTERVAL,
    })
    expect(middle.samples).toHaveLength(0)
  })

  test('窗口结束用「增量 ÷ 增量」产出一点，并把窗口滚到下一个', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([
        ['energy', input(1100, 'OK', W0 + HOUR)],
        ['flow', input(600, 'OK', W0 + HOUR)],
      ]),
      states: new Map([['p1', {
        pointId: 'p1',
        accumulator: null,
        lastSourceMillis: null,
        windowStartMillis: W0,
        windowBaseline: { energy: 1000, flow: 500 },
        windowEmittedMillis: null,
      }]]),
      nowMillis: W0 + HOUR,
      intervalMillis: INTERVAL,
    })
    // (1100-1000) / (600-500) = 1
    expect(result.samples).toHaveLength(1)
    expect(result.samples[0]?.value).toBe(1)
    expect(result.samples[0]?.key).toBe('unitEnergy')
    // 时刻是窗口终点，不是「现在」：图表按采样时刻落点。
    expect(result.samples[0]?.sourceTimeMillis).toBe(W0 + HOUR)
    expect(result.states[0]?.windowStartMillis).toBe(W0 + HOUR)
    expect(result.states[0]?.windowBaseline).toEqual({ energy: 1100, flow: 600 })
  })

  test('分母为 0 不产点（流量停走时吨水能耗没有意义）', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([
        ['energy', input(1100, 'OK', W0 + HOUR)],
        ['flow', input(500, 'OK', W0 + HOUR)],
      ]),
      states: new Map([['p1', {
        pointId: 'p1',
        accumulator: null,
        lastSourceMillis: null,
        windowStartMillis: W0,
        windowBaseline: { energy: 1000, flow: 500 },
        windowEmittedMillis: null,
      }]]),
      nowMillis: W0 + HOUR,
      intervalMillis: INTERVAL,
    })
    expect(result.samples).toHaveLength(0)
    expect(result.notes[0]).toContain('除数为 0')
  })

  test('同一个窗口重复求值不会产出第二个点', () => {
    const result = evaluateComputedPoints({
      definitions: [def],
      latest: new Map([
        ['energy', input(1100, 'OK', W0 + HOUR + INTERVAL)],
        ['flow', input(600, 'OK', W0 + HOUR + INTERVAL)],
      ]),
      states: new Map([['p1', {
        pointId: 'p1',
        accumulator: null,
        lastSourceMillis: null,
        windowStartMillis: W0,
        windowBaseline: { energy: 1000, flow: 500 },
        windowEmittedMillis: W0 + HOUR,
      }]]),
      nowMillis: W0 + HOUR + INTERVAL,
      intervalMillis: INTERVAL,
    })
    expect(result.samples).toHaveLength(0)
    expect(result.states[0]?.windowStartMillis).toBe(W0 + HOUR)
  })
})

describe('链式计算点', () => {
  test('引用另一个计算点时按依赖顺序在同一轮算出，不等下一个采集周期', () => {
    const base = definition({
      id: 'p1',
      key: 'flowTotal',
      kind: 'INTEGRAL',
      expression: { op: 'POINT', key: 'rate' },
      rateWindowSeconds: 3600,
    })
    const derived = definition({
      id: 'p2',
      key: 'doubled',
      expression: { op: 'MUL', left: { op: 'POINT', key: 'flowTotal' }, right: { op: 'NUMBER', value: 2 } },
    })
    const result = evaluateComputedPoints({
      definitions: [derived, base],
      latest: new Map([['rate', input(36)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples.map((sample) => sample.key)).toEqual(['flowTotal', 'doubled'])
    expect(result.samples[1]?.value).toBe(0)
  })

  test('循环引用不会死循环，跳过并留一条说明', () => {
    const first = definition({ id: 'p1', key: 'a', expression: { op: 'POINT', key: 'b' }, inputs: ['b'] })
    const second = definition({ id: 'p2', key: 'b', expression: { op: 'POINT', key: 'a' }, inputs: ['a'] })
    const result = evaluateComputedPoints({
      definitions: [first, second],
      latest: new Map(),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.notes.join()).toContain('循环引用')
  })
})

describe('整体约束', () => {
  test('没有定义时什么都不产出', () => {
    const result = evaluateComputedPoints({
      definitions: [],
      latest: new Map(),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.samples).toHaveLength(0)
    expect(result.states).toHaveLength(0)
  })

  test('精度会写进压缩精度表，供写侧按点位压缩历史', () => {
    const result = evaluateComputedPoints({
      definitions: [definition({ expression: { op: 'POINT', key: 'a' }, historyPrecision: 0.5 })],
      latest: new Map([['a', input(1)]]),
      states: new Map(),
      nowMillis: T0,
      intervalMillis: INTERVAL,
    })
    expect(result.precisions.get('result')).toBe(0.5)
  })
})

/**
 * 试算外推：累计量是时间的函数，只给当前输入必然算成 0。
 * 这里把「给一个模拟时长之后该是多少」的折算口径钉住，免得试算与真跑两套算法。
 */
describe('试算外推（projectIntegral）', () => {
  test('每小时 6 的速率跑一小时，增量就是 6', () => {
    const result = projectIntegral({ rate: 6, rateWindowSeconds: 3600, durationSeconds: 3600 })
    expect(result.increment).toBeCloseTo(6, 10)
    expect(result.value).toBeCloseTo(6, 10)
  })

  test('已有累计会接着加，而不是从 0 重来', () => {
    const result = projectIntegral({ rate: 6, rateWindowSeconds: 3600, durationSeconds: 3600, accumulator: 100 })
    expect(result.value).toBeCloseTo(106, 10)
  })

  test('速率窗口是 60 时按「每分钟多少」折算', () => {
    const result = projectIntegral({ rate: 6, rateWindowSeconds: 60, durationSeconds: 3600 })
    expect(result.increment).toBeCloseTo(360, 10)
  })

  test('负速率也照算（净回流不是错误数据）', () => {
    const result = projectIntegral({ rate: -6, rateWindowSeconds: 3600, durationSeconds: 1800 })
    expect(result.increment).toBeCloseTo(-3, 10)
    expect(result.value).toBeCloseTo(-3, 10)
  })

  test('速率窗口缺失或为 0 时退回默认窗口，不抛也不除零', () => {
    const missing = projectIntegral({ rate: 6, durationSeconds: 3600 })
    const zero = projectIntegral({ rate: 6, rateWindowSeconds: 0, durationSeconds: 3600 })
    expect(missing.increment).toBeCloseTo(6, 10)
    expect(zero.increment).toBeCloseTo(6, 10)
  })

  test('模拟时长不是正数时增量为 0，结果仍是已有累计', () => {
    const result = projectIntegral({ rate: 6, rateWindowSeconds: 3600, durationSeconds: 0, accumulator: 42 })
    expect(result.increment).toBe(0)
    expect(result.value).toBeCloseTo(42, 10)
  })

  test('按点位精度收口', () => {
    const result = projectIntegral({ rate: 1, rateWindowSeconds: 3600, durationSeconds: 100, precision: 4 })
    expect(result.value).toBeCloseTo(0.0278, 10)
  })
})

/**
 * 窗口点试算：先逐输入求差、再用差值求值。
 * 这条口径决定了 `DIV(电量累计, 水量累计)` 算的是「电量差 ÷ 水量差」，
 * 而不是「比值之差」——两者在小数点上都不报错，只有对着量纲才发现算错。
 */
describe('窗口试算（projectWindow）', () => {
  const point = (key: string): ComputedExpression => ({ op: 'POINT', key })

  test('单点：当前值减起点值', () => {
    const result = projectWindow({
      expression: point('energy'),
      current: new Map([['energy', 112.5]]),
      baseline: { energy: 100 },
    })
    expect(result.value).toBeCloseTo(12.5, 10)
    expect(result.error).toBeNull()
  })

  test('除法：得到的是两个增量之比（吨水能耗）', () => {
    const result = projectWindow({
      expression: { op: 'DIV', left: point('energy'), right: point('water') },
      current: new Map([['energy', 112.5], ['water', 138]]),
      baseline: { energy: 100, water: 100 },
      precision: 3,
    })
    expect(result.value).toBeCloseTo(0.329, 10)
    expect(result.deltas).toEqual({ energy: 12.5, water: 38 })
  })

  test('缺起点值就不出数，并点名是哪个键', () => {
    const result = projectWindow({
      expression: { op: 'DIV', left: point('energy'), right: point('water') },
      current: new Map([['energy', 112.5], ['water', 138]]),
      baseline: { energy: 100 },
    })
    expect(result.value).toBeNull()
    expect(result.error).toContain('water')
  })

  test('当前值缺失同样不出数', () => {
    const result = projectWindow({
      expression: point('energy'),
      current: new Map([['energy', null]]),
      baseline: { energy: 100 },
    })
    expect(result.value).toBeNull()
    expect(result.error).toContain('energy')
  })

  test('分母增量为 0（这一小时没用水）不出数，也不写 0', () => {
    const result = projectWindow({
      expression: { op: 'DIV', left: point('energy'), right: point('water') },
      current: new Map([['energy', 112.5], ['water', 100]]),
      baseline: { energy: 100, water: 100 },
    })
    expect(result.value).toBeNull()
    expect(result.error).not.toBeNull()
  })

  test('起点比当前值大（换表、回零）按真实差值算，负数不吞', () => {
    const result = projectWindow({
      expression: point('energy'),
      current: new Map([['energy', 5]]),
      baseline: { energy: 1000 },
    })
    expect(result.value).toBeCloseTo(-995, 10)
  })
})
