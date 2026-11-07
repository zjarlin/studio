import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceSfc,
  defineBlock,
  evaluateCondition,
  evaluateFbd,
  fbdOrder,
  FBD_BLOCKS,
  parseSource,
  SFC_BRANCH_TYPES,
  SFC_STEP_TYPES,
  validateFbd,
  validateSfc
} from './control-logic.mjs'

const block = (id, type, inputs = {}) => ({ id, type, inputs })
const fbd = (blocks) => ({ blocks })

test('parseSource 区分外部变量、常量与上游输出', () => {
  assert.deepEqual(parseSource('#temp'), { kind: 'tag', tag: 'temp' })
  assert.deepEqual(parseSource('=42'), { kind: 'constant', value: 42 })
  assert.deepEqual(parseSource('=TRUE'), { kind: 'constant', value: true })
  assert.deepEqual(parseSource('=run'), { kind: 'constant', value: 'run' })
  assert.deepEqual(parseSource('blk1.Q'), { kind: 'block', block: 'blk1', port: 'Q' })
  for (const bad of ['', '   ', '#', '.Q', 'blk1.', null, undefined]) {
    assert.equal(parseSource(bad), null)
  }
})

test('validateFbd 检查引脚接线、未知类型与悬空引用', () => {
  assert.deepEqual(validateFbd(fbd([block('a', 'AND', { a: '#x', b: '=TRUE' })])), [])
  assert.ok(validateFbd(fbd([block('a', 'AND', { a: '#x' })]))[0].includes('引脚 b 未接线'))
  assert.ok(validateFbd(fbd([block('a', 'NOPE', {})]))[0].includes('未知功能块类型'))
  assert.ok(
    validateFbd(fbd([block('a', 'AND', { a: 'zzz.Q', b: '=TRUE' })]))[0].includes('不存在的功能块')
  )
  assert.ok(
    validateFbd(fbd([block('a', 'AND', { a: '#x', b: '=TRUE', c: '=1' })]))[0].includes(
      '不存在引脚 c'
    )
  )
  // 'x.y' 是合法的上游输出引用；缺少引脚名的 'x.' 才是无效引用。
  assert.deepEqual(validateFbd(fbd([{ id: 'a', type: 'AND', inputs: { a: '#t', b: '=1' } }])), [])
  assert.ok(
    validateFbd(fbd([{ id: 'a', type: 'AND', inputs: { a: 'x.', b: '=1' } }]))[0].includes(
      '引用无效'
    )
  )
  assert.ok(validateFbd(fbd([{ type: 'AND', inputs: {} }]))[0].includes('缺少 id'))
  assert.ok(
    validateFbd(
      fbd([block('a', 'AND', { a: '=1', b: '=1' }), block('a', 'OR', { a: '=1', b: '=1' })])
    )[0].includes('id 重复')
  )
  // 上游存在但没有该输出引脚：NOT 只有 Q。
  assert.ok(
    validateFbd(
      fbd([block('b', 'NOT', { a: '#x' }), block('a', 'AND', { a: 'b.XX', b: '=1' })])
    )[0].includes('不存在输出引脚')
  )
  // 上游完全不存在时按悬空引用处理。
  assert.ok(
    validateFbd(fbd([block('a', 'AND', { a: 'b.Q', b: '=1' })]))[0].includes('不存在的功能块')
  )
})

test('validateFbd 检测环，含自引用', () => {
  const errors = validateFbd(
    fbd([block('a', 'ADD', { a: 'b.Q', b: '=1' }), block('b', 'ADD', { a: 'a.Q', b: '=1' })])
  )
  assert.ok(errors.some((item) => item.includes('环')))
  // 自引用是最短的环，同样必须被拒绝。
  assert.ok(validateFbd(fbd([block('a', 'AND', { a: 'a.Q', b: '=TRUE' })]))[0].includes('环'))
})

test('fbdOrder 按依赖给出求值顺序', () => {
  const sheet = fbd([
    block('out', 'ADD', { a: 'mid.Q', b: '=1' }),
    block('mid', 'MUL', { a: '#x', b: '=2' }),
    block('cmp', 'GT', { a: 'out.Q', b: '=5' })
  ])
  assert.deepEqual(fbdOrder(sheet), ['mid', 'out', 'cmp'])
  assert.throws(() => fbdOrder(fbd([block('a', 'AND', { a: '#x' })])), /未接线/)
})

test('逻辑功能块覆盖与或非异或及派生门', () => {
  const run = (type, inputs, tags = {}) =>
    evaluateFbd(fbd([block('b', type, inputs)]), tags, { now: 0 }).outputs.b.Q
  assert.equal(run('AND', { a: '=true', b: '=true' }), true)
  assert.equal(run('AND', { a: '=true', b: '=false' }), false)
  assert.equal(run('OR', { a: '=false', b: '=true' }), true)
  assert.equal(run('NOT', { a: '=false' }), true)
  assert.equal(run('XOR', { a: '=true', b: '=false' }), true)
  assert.equal(run('XOR', { a: '=true', b: '=true' }), false)
  assert.equal(run('NAND', { a: '=true', b: '=true' }), false)
  assert.equal(run('NOR', { a: '=false', b: '=false' }), true)
  // 外部变量为 0/字符串 也被识别为假。
  assert.equal(run('AND', { a: '#flag', b: '=true' }, { flag: 0 }), false)
  assert.equal(run('AND', { a: '#flag', b: '=true' }, { flag: 'on' }), true)
})

test('算术与比较功能块按数值语义求值并拒绝非数值', () => {
  const run = (type, inputs, tags = {}) =>
    evaluateFbd(fbd([block('b', type, inputs)]), tags, { now: 0 }).outputs.b.Q
  assert.equal(run('ADD', { a: '=2', b: '=3' }), 5)
  assert.equal(run('SUB', { a: '=2', b: '=3' }), -1)
  assert.equal(run('MUL', { a: '=2', b: '=3' }), 6)
  assert.equal(run('DIV', { a: '=6', b: '=3' }), 2)
  assert.equal(run('DIV', { a: '=6', b: '=0' }), null)
  assert.equal(run('MOD', { a: '=7', b: '=3' }), 1)
  assert.equal(run('ABS', { a: '=-3' }), 3)
  assert.equal(run('MIN', { a: '=2', b: '=3' }), 2)
  assert.equal(run('MAX', { a: '=2', b: '=3' }), 3)
  assert.equal(run('MOVE', { a: '#level' }, { level: 7 }), 7)
  assert.equal(run('SEL', { g: '=true', a: '=1', b: '=2' }), 1)
  assert.equal(run('SEL', { g: '=false', a: '=1', b: '=2' }), 2)
  assert.equal(run('LIMIT', { in: '=9', min: '=1', max: '=5' }), 5)
  assert.equal(run('LIMIT', { in: '=-2', min: '=1', max: '=5' }), 1)
  assert.equal(run('ADD', { a: '#text', b: '=1' }, { text: 'abc' }), null)
  for (const [op, expected] of [
    ['GT', true],
    ['GE', true],
    ['LT', false],
    ['LE', false],
    ['EQ', false],
    ['NE', true]
  ]) {
    assert.equal(run(op, { a: '=2', b: '=1' }), expected, op)
  }
  assert.equal(run('EQ', { a: '#s', b: '=on' }, { s: 'on' }), true)
})

test('TON 接通延时按真实时间推进并在输入上升沿重新计时', () => {
  const sheet = fbd([block('t', 'TON', { IN: '#start', PT: '=1000' })])
  let state = {}
  const step = (tags, now) => {
    const result = evaluateFbd(sheet, tags, { now, state })
    state = result.state
    return result.outputs.t
  }
  // 输入未接通：不计时。
  assert.deepEqual(step({ start: false }, 0), { Q: false, ET: 0 })
  // 上升沿开始计时，未到 PT 不输出。
  assert.deepEqual(step({ start: true }, 1000), { Q: false, ET: 0 })
  assert.equal(step({ start: true }, 1500).Q, false)
  assert.equal(step({ start: true }, 1500).ET, 500)
  // 到 PT 输出。
  assert.equal(step({ start: true }, 2000).Q, true)
  // 输入断开复位。
  assert.deepEqual(step({ start: false }, 2500), { Q: false, ET: 0 })
  // 再次上升沿从零重新计时。
  assert.equal(step({ start: true }, 3000).ET, 0)
  assert.equal(step({ start: true }, 3500).Q, false)
})

test('TOF 断开延时与 TP 脉冲', () => {
  const tof = fbd([block('t', 'TOF', { IN: '#run', PT: '=1000' })])
  let state = {}
  const stepTof = (tags, now) => {
    const result = evaluateFbd(tof, tags, { now, state })
    state = result.state
    return result.outputs.t
  }
  assert.deepEqual(stepTof({ run: true }, 0), { Q: true, ET: 0 })
  assert.equal(stepTof({ run: false }, 0).Q, true)
  assert.equal(stepTof({ run: false }, 500).Q, true)
  assert.equal(stepTof({ run: false }, 1000).Q, false)

  const tp = fbd([block('t', 'TP', { IN: '#pulse', PT: '=500' })])
  let tpState = {}
  const stepTp = (tags, now) => {
    const result = evaluateFbd(tp, tags, { now, state: tpState })
    tpState = result.state
    return result.outputs.t
  }
  // 上升沿当拍即输出脉冲，宽度为 PT；脉冲结束后同一次输入保持不再触发。
  assert.deepEqual(stepTp({ pulse: true }, 0), { Q: true, ET: 0 })
  assert.equal(stepTp({ pulse: true }, 300).Q, true)
  assert.equal(stepTp({ pulse: true }, 600).Q, false)
  // 输入断开后再接通，产生新的脉冲。
  assert.equal(stepTp({ pulse: false }, 700).Q, false)
  assert.equal(stepTp({ pulse: true }, 800).Q, true)
})

test('计数功能块按边沿计数并支持复位与置位', () => {
  const ctu = fbd([block('c', 'CTU', { CU: '#pulse', R: '#reset', PV: '=3' })])
  let state = {}
  const step = (tags, now = 0) => {
    const result = evaluateFbd(ctu, tags, { now, state })
    state = result.state
    return result.outputs.c
  }
  assert.deepEqual(step({ pulse: false, reset: false }), { Q: false, CV: 0 })
  // 电平持续期间只计一次。
  assert.deepEqual(step({ pulse: true, reset: false }), { Q: false, CV: 1 })
  assert.deepEqual(step({ pulse: true, reset: false }), { Q: false, CV: 1 })
  assert.deepEqual(step({ pulse: false, reset: false }), { Q: false, CV: 1 })
  assert.deepEqual(step({ pulse: true, reset: false }), { Q: false, CV: 2 })
  assert.deepEqual(step({ pulse: false, reset: false }), { Q: false, CV: 2 })
  assert.deepEqual(step({ pulse: true, reset: false }), { Q: true, CV: 3 })
  assert.deepEqual(step({ pulse: false, reset: true }), { Q: false, CV: 0 })

  const ctd = fbd([block('c', 'CTD', { CD: '#pulse', LD: '#load', PV: '=2' })])
  let dState = {}
  const stepD = (tags) => {
    const result = evaluateFbd(ctd, tags, { now: 0, state: dState })
    dState = result.state
    return result.outputs.c
  }
  assert.deepEqual(stepD({ pulse: false, load: true }), { Q: false, CV: 2 })
  assert.deepEqual(stepD({ pulse: true, load: false }), { Q: false, CV: 1 })
  assert.deepEqual(stepD({ pulse: false, load: false }), { Q: false, CV: 1 })
  assert.deepEqual(stepD({ pulse: true, load: false }), { Q: true, CV: 0 })
})

test('CTUD 按 IEC 引脚集双向计数并区分 QU/QD', () => {
  // IEC 61131-3 的 CTUD 只有 CU/CD/R/PV；LD 属于 CTD。
  assert.deepEqual(FBD_BLOCKS.CTUD.inputs, ['CU', 'CD', 'R', 'PV'])
  const sheet = fbd([block('c', 'CTUD', { CU: '#up', CD: '#down', R: '#r', PV: '=2' })])
  let state = {}
  const step = (tags) => {
    const result = evaluateFbd(sheet, tags, { now: 0, state })
    state = result.state
    return result.outputs.c
  }
  // QD 表示 CV<=0，因此 CV=1 与 2 时 QD 均为假。
  assert.deepEqual(step({ up: false, down: false, r: false }), { QU: false, QD: true, CV: 0 })
  assert.deepEqual(step({ up: true, down: false, r: false }), { QU: false, QD: false, CV: 1 })
  assert.deepEqual(step({ up: false, down: false, r: false }), { QU: false, QD: false, CV: 1 })
  assert.deepEqual(step({ up: true, down: false, r: false }), { QU: true, QD: false, CV: 2 })
  assert.deepEqual(step({ up: false, down: true, r: false }), { QU: false, QD: false, CV: 1 })
  assert.deepEqual(step({ up: false, down: true, r: true }), { QU: false, QD: true, CV: 0 })
})

test('RS 复位优先与 SR 置位优先的锁存语义', () => {
  const rs = fbd([block('l', 'RS', { S: '#s', R1: '#r' })])
  let state = {}
  const stepRs = (tags) => {
    const result = evaluateFbd(rs, tags, { now: 0, state })
    state = result.state
    return result.outputs.l.Q1
  }
  assert.equal(stepRs({ s: true, r: false }), true)
  assert.equal(stepRs({ s: false, r: false }), true)
  // 同时为真时复位优先。
  assert.equal(stepRs({ s: true, r: true }), false)
  assert.equal(stepRs({ s: false, r: false }), false)

  const sr = fbd([block('l', 'SR', { S1: '#s', R: '#r' })])
  let srState = {}
  const stepSr = (tags) => {
    const result = evaluateFbd(sr, tags, { now: 0, state: srState })
    srState = result.state
    return result.outputs.l.Q1
  }
  assert.equal(stepSr({ s: false, r: false }), false)
  assert.equal(stepSr({ s: true, r: false }), true)
  assert.equal(stepSr({ s: false, r: true }), false)
  assert.equal(stepSr({ s: false, r: false }), false)
  // 同时为真时置位优先。
  assert.equal(stepSr({ s: true, r: true }), true)
})

test('defineBlock 注册自定义功能块并在图中复用', () => {
  defineBlock('CLAMP', {
    label: '自定义限幅',
    inputs: ['in', 'low', 'high'],
    outputs: ['Q'],
    body: (args) => {
      let value = Number(args.in)
      if (!Number.isFinite(value)) return { Q: null }
      value = Math.max(Number(args.low), value)
      value = Math.min(Number(args.high), value)
      return { Q: value }
    }
  })
  assert.equal(FBD_BLOCKS.CLAMP.category, 'program')
  assert.equal(FBD_BLOCKS.CLAMP.custom, true)
  const sheet = fbd([block('c', 'CLAMP', { in: '#v', low: '=0', high: '=10' })])
  assert.deepEqual(validateFbd(sheet), [])
  assert.equal(evaluateFbd(sheet, { v: 42 }, { now: 0 }).outputs.c.Q, 10)
  assert.equal(evaluateFbd(sheet, { v: -5 }, { now: 0 }).outputs.c.Q, 0)
  // 名称校验：必须以大写字母开头，且不能与内置功能块同名。
  assert.throws(
    () => defineBlock('bad name', { inputs: ['a'], outputs: ['Q'], body: () => ({}) }),
    /大写字母/
  )
  assert.throws(
    () => defineBlock('AND', { inputs: ['a'], outputs: ['Q'], body: () => ({}) }),
    /已存在/
  )
  assert.throws(
    () => defineBlock('EMPTY', { inputs: [], outputs: ['Q'], body: () => ({}) }),
    /至少需要一个输入引脚/
  )
  assert.throws(() => defineBlock('NOBODY', { inputs: ['a'], outputs: ['Q'] }), /需要实现函数/)
})

test('evaluateFbd 支持嵌套：上游输出驱动下游引脚', () => {
  const sheet = fbd([
    block('cmp', 'GT', { a: '#temp', b: '=60' }),
    block('alarm', 'AND', { a: 'cmp.Q', b: '#enable' })
  ])
  assert.deepEqual(fbdOrder(sheet), ['cmp', 'alarm'])
  const context = { now: 0 }
  assert.equal(evaluateFbd(sheet, { temp: 80, enable: true }, context).outputs.alarm.Q, true)
  assert.equal(evaluateFbd(sheet, { temp: 80, enable: false }, context).outputs.alarm.Q, false)
  assert.equal(evaluateFbd(sheet, { temp: 40, enable: true }, context).outputs.alarm.Q, false)
  assert.equal(evaluateFbd(sheet, { temp: 'x', enable: true }, context).outputs.alarm.Q, false)
})

test('evaluateCondition 支持比较、逻辑组合与布尔变量', () => {
  const tags = { temp: 80, ready: true, name: 'pump' }
  assert.equal(evaluateCondition('#temp > 60', tags), true)
  assert.equal(evaluateCondition('#temp >= 80', tags), true)
  assert.equal(evaluateCondition('#temp < 60', tags), false)
  assert.equal(evaluateCondition('#temp > 60 && #ready', tags), true)
  assert.equal(evaluateCondition('#temp > 90 && #ready', tags), false)
  assert.equal(evaluateCondition('#temp > 90 || #ready', tags), true)
  assert.equal(evaluateCondition('TRUE', tags), true)
  assert.equal(evaluateCondition('FALSE', tags), false)
  assert.equal(evaluateCondition('#ready', tags), true)
  assert.equal(evaluateCondition('#name == pump', tags), true)
  assert.equal(evaluateCondition('#name != pump', tags), false)
  assert.equal(evaluateCondition('', tags), false)
  assert.equal(evaluateCondition('#missing > 1', tags), false)
})

const sfcChart = (steps, transitions) => ({ steps, transitions })

test('validateSfc 检查初始步、端点与条件', () => {
  const valid = sfcChart(
    [
      { id: 's0', type: SFC_STEP_TYPES.INITIAL },
      { id: 's1', type: SFC_STEP_TYPES.NORMAL }
    ],
    [{ id: 't1', from: 's0', to: 's1', condition: 'TRUE' }]
  )
  assert.deepEqual(validateSfc(valid), [])
  assert.ok(validateSfc(sfcChart([{ id: 's0' }], [])).some((e) => e.includes('只能有一个初始步')))
  assert.ok(
    validateSfc(
      sfcChart(
        [
          { id: 's0', type: 'INITIAL' },
          { id: 's1', type: 'INITIAL' }
        ],
        []
      )
    ).some((e) => e.includes('只能有一个初始步'))
  )
  assert.ok(
    validateSfc(
      sfcChart(
        [{ id: 's0', type: 'INITIAL' }],
        [{ id: 't1', from: 's0', to: 'nope', condition: 'TRUE' }]
      )
    ).some((e) => e.includes('终点不存在'))
  )
  assert.ok(
    validateSfc(
      sfcChart([{ id: 's0', type: 'INITIAL' }], [{ id: 't1', from: 's0', condition: '   ' }])
    ).some((e) => e.includes('缺少条件表达式'))
  )
  assert.ok(
    validateSfc(sfcChart([{ id: 's0', type: 'WEIRD' }], [])).some((e) => e.includes('未知步类型'))
  )
})

test('advanceSfc 从初始步开始并按条件推进', () => {
  const chart = sfcChart(
    [
      { id: 's0', name: '待机', type: SFC_STEP_TYPES.INITIAL },
      { id: 's1', name: '运行', type: SFC_STEP_TYPES.NORMAL }
    ],
    [{ id: 't1', from: 's0', to: 's1', condition: '#start' }]
  )
  const waiting = advanceSfc(chart, {
    tags: { start: false },
    now: 1000,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(waiting.active, ['s0'])
  assert.deepEqual(waiting.fired, [])
  const running = advanceSfc(chart, { tags: { start: true }, now: 2000, state: waiting })
  assert.deepEqual(running.active, ['s1'])
  assert.deepEqual(running.fired, [{ id: 't1', from: 's0', to: 's1', condition: '#start' }])
})

test('advanceSfc 选择分支按优先级取第一条为真的转换', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 'high', type: 'NORMAL' },
      { id: 'low', type: 'NORMAL' }
    ],
    [
      {
        id: 'tLow',
        from: 's0',
        to: 'low',
        condition: 'TRUE',
        branchId: 'b1',
        branchType: SFC_BRANCH_TYPES.SELECT,
        priority: 2
      },
      {
        id: 'tHigh',
        from: 's0',
        to: 'high',
        condition: '#hot',
        branchId: 'b1',
        branchType: SFC_BRANCH_TYPES.SELECT,
        priority: 1
      }
    ]
  )
  const hot = advanceSfc(chart, {
    tags: { hot: true },
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(hot.active, ['high'])
  const cold = advanceSfc(chart, {
    tags: { hot: false },
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(cold.active, ['low'])
})

test('advanceSfc 并行分支同时激活多条路径', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 'a', type: 'NORMAL' },
      { id: 'b', type: 'NORMAL' }
    ],
    [
      {
        id: 'ta',
        from: 's0',
        to: 'a',
        condition: 'TRUE',
        branchId: 'p',
        branchType: SFC_BRANCH_TYPES.PARALLEL
      },
      {
        id: 'tb',
        from: 's0',
        to: 'b',
        condition: 'TRUE',
        branchId: 'p',
        branchType: SFC_BRANCH_TYPES.PARALLEL
      }
    ]
  )
  const parallel = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(parallel.active.sort(), ['a', 'b'])
  assert.equal(parallel.fired.length, 2)
})

test('advanceSfc 选择分支缺少优先级时报错', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 'a', type: 'NORMAL' }
    ],
    [
      {
        id: 't',
        from: 's0',
        to: 'a',
        condition: 'TRUE',
        branchId: 'b',
        branchType: SFC_BRANCH_TYPES.SELECT
      }
    ]
  )
  assert.ok(validateSfc(chart).some((e) => e.includes('都需要优先级')))
  assert.throws(() => advanceSfc(chart, { tags: {} }), /优先级/)
})

test('advanceSfc 支持跳转（to 为空表示结束该路径）', () => {
  const chart = sfcChart(
    [{ id: 's0', type: 'INITIAL' }],
    [{ id: 'end', from: 's0', to: null, condition: 'TRUE' }]
  )
  const ended = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(ended.active, [])
  assert.deepEqual(ended.fired, [{ id: 'end', from: 's0', to: null, condition: 'TRUE' }])
})

test('advanceSfc 单步调试每次只走一条转换', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 's1', type: 'NORMAL' },
      { id: 's2', type: 'NORMAL' }
    ],
    [
      { id: 't1', from: 's0', to: 's1', condition: 'TRUE' },
      { id: 't2', from: 's1', to: 's2', condition: 'TRUE' }
    ]
  )
  const first = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} },
    singleStep: true
  })
  assert.deepEqual(first.active, ['s1'])
  const second = advanceSfc(chart, { tags: {}, now: 0, state: first, singleStep: true })
  assert.deepEqual(second.active, ['s2'])
})

test('advanceSfc 单步循环在末步回到初始步', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 's1', type: 'NORMAL' }
    ],
    [
      { id: 't1', from: 's0', to: 's1', condition: 'TRUE' },
      { id: 't2', from: 's1', to: 's0', condition: 'TRUE' }
    ]
  )
  const one = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} },
    singleStep: true
  })
  assert.deepEqual(one.active, ['s1'])
  const two = advanceSfc(chart, { tags: {}, now: 100, state: one, singleStep: true })
  assert.deepEqual(two.active, ['s0'])
})

test('advanceSfc 超时报警只在首次超时时上报一次', () => {
  const chart = sfcChart([{ id: 's0', type: 'INITIAL', name: '启动', timeoutMillis: 1000 }], [])
  const start = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(start.alarmsRaised, [])
  const late = advanceSfc(chart, { tags: {}, now: 1000, state: start })
  assert.deepEqual(late.alarmsRaised, [
    { step: 's0', name: '启动', kind: 'TIMEOUT', timeoutMillis: 1000 }
  ])
  const again = advanceSfc(chart, { tags: {}, now: 1500, state: late })
  assert.deepEqual(again.alarmsRaised, [])
})

test('advanceSfc 输出活动步的动作', () => {
  const chart = sfcChart(
    [
      { id: 's0', type: 'INITIAL' },
      { id: 's1', type: 'NORMAL', actions: [{ kind: 'set', target: 'valve', value: true }] }
    ],
    [{ id: 't1', from: 's0', to: 's1', condition: 'TRUE' }]
  )
  const result = advanceSfc(chart, {
    tags: {},
    now: 0,
    state: { active: [], since: {}, alarms: {} }
  })
  assert.deepEqual(result.actions, [{ step: 's1', kind: 'set', target: 'valve', value: true }])
})
