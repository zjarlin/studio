// 图形化编程语言-控制逻辑（白皮书 §5.6）：功能块图（FBD）与顺序功能图（SFC），
// 遵循 IEC 61131-3 的功能块/步-转换语义。纯求值逻辑，不接触 DOM 与后端。

const toNumber = (value) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const logic = (value) => Boolean(value)

/** 功能块目录：白皮书要求覆盖变量/常量标签、逻辑、算术、比较、定时、计数、逻辑控制器与程序块。 */
export const FBD_CATEGORIES = [
  { value: 'logic', label: '逻辑功能块' },
  { value: 'arith', label: '算术功能块' },
  { value: 'compare', label: '比较功能块' },
  { value: 'timer', label: '定时功能块' },
  { value: 'counter', label: '计数功能块' },
  { value: 'latch', label: '逻辑控制器' },
  { value: 'program', label: '程序块' }
]

/**
 * 功能块定义：inputs 声明必填引脚（'?' 表示可选），outputs 声明输出引脚。
 * 定时/计数/锁存类功能块带状态，求值时按实例保留。
 */
export const FBD_BLOCKS = {
  AND: { label: '与', category: 'logic', inputs: ['a', 'b'], outputs: ['Q'] },
  OR: { label: '或', category: 'logic', inputs: ['a', 'b'], outputs: ['Q'] },
  NOT: { label: '非', category: 'logic', inputs: ['a'], outputs: ['Q'] },
  XOR: { label: '异或', category: 'logic', inputs: ['a', 'b'], outputs: ['Q'] },
  NAND: { label: '与非', category: 'logic', inputs: ['a', 'b'], outputs: ['Q'] },
  NOR: { label: '或非', category: 'logic', inputs: ['a', 'b'], outputs: ['Q'] },
  ADD: { label: '加', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  SUB: { label: '减', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  MUL: { label: '乘', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  DIV: { label: '除', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  MOD: { label: '取模', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  ABS: { label: '绝对值', category: 'arith', inputs: ['a'], outputs: ['Q'] },
  MIN: { label: '最小值', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  MAX: { label: '最大值', category: 'arith', inputs: ['a', 'b'], outputs: ['Q'] },
  MOVE: { label: '赋值', category: 'arith', inputs: ['a'], outputs: ['Q'] },
  SEL: { label: '二选一', category: 'arith', inputs: ['g', 'a', 'b'], outputs: ['Q'] },
  LIMIT: { label: '限幅', category: 'arith', inputs: ['in', 'min', 'max'], outputs: ['Q'] },
  GT: { label: '大于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  GE: { label: '大于等于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  LT: { label: '小于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  LE: { label: '小于等于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  EQ: { label: '等于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  NE: { label: '不等于', category: 'compare', inputs: ['a', 'b'], outputs: ['Q'] },
  TON: {
    label: '接通延时',
    category: 'timer',
    inputs: ['IN', 'PT'],
    outputs: ['Q', 'ET'],
    stateful: true
  },
  TOF: {
    label: '断开延时',
    category: 'timer',
    inputs: ['IN', 'PT'],
    outputs: ['Q', 'ET'],
    stateful: true
  },
  TP: {
    label: '脉冲',
    category: 'timer',
    inputs: ['IN', 'PT'],
    outputs: ['Q', 'ET'],
    stateful: true
  },
  CTU: {
    label: '加计数',
    category: 'counter',
    inputs: ['CU', 'R', 'PV'],
    outputs: ['Q', 'CV'],
    stateful: true
  },
  CTD: {
    label: '减计数',
    category: 'counter',
    inputs: ['CD', 'LD', 'PV'],
    outputs: ['Q', 'CV'],
    stateful: true
  },
  CTUD: {
    label: '加减计数',
    category: 'counter',
    // IEC 61131-3 CTUD 引脚集为 CU/CD/R/PV；LD 只属于 CTD。
    inputs: ['CU', 'CD', 'R', 'PV'],
    outputs: ['QU', 'QD', 'CV'],
    stateful: true
  },
  RS: {
    label: '复位优先锁存',
    category: 'latch',
    inputs: ['S', 'R1'],
    outputs: ['Q1'],
    stateful: true
  },
  SR: {
    label: '置位优先锁存',
    category: 'latch',
    inputs: ['S1', 'R'],
    outputs: ['Q1'],
    stateful: true
  }
}

/** 自定义功能块：把特定逻辑封装为可调用功能块（白皮书「自定义功能块」）。 */
export function defineBlock(name, definition, registry = FBD_BLOCKS) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('功能块名称不能为空')
  if (/^[A-Z][A-Z0-9_]*$/.test(name) === false)
    throw new Error('功能块名称只能是大写字母、数字与下划线')
  if (Object.hasOwn(registry, name)) throw new Error(`功能块已存在：${name}`)
  const inputs = [...new Set(definition?.inputs ?? [])]
  if (!inputs.length) throw new Error('自定义功能块至少需要一个输入引脚')
  if (!Array.isArray(definition?.outputs) || !definition.outputs.length) {
    throw new Error('自定义功能块至少需要一个输出引脚')
  }
  if (typeof definition?.body !== 'function') throw new Error('自定义功能块需要实现函数')
  registry[name] = {
    label: definition.label ?? name,
    category: 'program',
    inputs,
    outputs: [...definition.outputs],
    custom: true,
    body: definition.body
  }
  return registry[name]
}

/** 源引用解析：'#tag' 外部变量、'=常量' 字面量、'blockId.port' 上游输出。 */
export function parseSource(reference) {
  const text = String(reference ?? '').trim()
  if (!text) return null
  if (text.startsWith('#')) {
    const tag = text.slice(1).trim()
    return tag ? { kind: 'tag', tag } : null
  }
  if (text.startsWith('=')) return { kind: 'constant', value: literal(text.slice(1)) }
  const separator = text.lastIndexOf('.')
  if (separator <= 0 || separator === text.length - 1) return null
  return { kind: 'block', block: text.slice(0, separator), port: text.slice(separator + 1) }
}

function literal(text) {
  const trimmed = text.trim()
  if (trimmed === 'TRUE' || trimmed === 'true') return true
  if (trimmed === 'FALSE' || trimmed === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed)
  return trimmed
}

/**
 * 校验功能块图：节点唯一、类型已知、引脚存在、源可解析、必填引脚齐全、可拓扑求值（无环）。
 * 返回错误列表，空数组表示合法。
 */
export function validateFbd(sheet, registry = FBD_BLOCKS) {
  const errors = []
  const blocks = sheet?.blocks ?? []
  const ids = new Set()
  for (const block of blocks) {
    if (!block?.id) {
      errors.push('功能块缺少 id')
      continue
    }
    if (ids.has(block.id)) errors.push(`功能块 id 重复：${block.id}`)
    ids.add(block.id)
    const definition = registry[block.type]
    if (!definition) {
      errors.push(`未知功能块类型：${block.type}`)
      continue
    }
    for (const port of definition.inputs) {
      const source = block.inputs?.[port]
      if (source === undefined || source === null || String(source).trim() === '') {
        errors.push(`功能块 ${block.id} 的引脚 ${port} 未接线`)
        continue
      }
      if (!parseSource(source)) errors.push(`功能块 ${block.id} 的引脚 ${port} 引用无效：${source}`)
    }
    for (const port of Object.keys(block.inputs ?? {})) {
      if (!definition.inputs.includes(port)) errors.push(`功能块 ${block.id} 不存在引脚 ${port}`)
    }
  }
  for (const block of blocks) {
    const definition = registry[block?.type]
    if (!definition) continue
    for (const port of definition.inputs) {
      const source = parseSource(block.inputs?.[port])
      if (source?.kind !== 'block') continue
      const upstream = blocks.find((item) => item?.id === source.block)
      if (!upstream) {
        errors.push(`功能块 ${block.id} 的引脚 ${port} 引用不存在的功能块 ${source.block}`)
        continue
      }
      const upstreamDefinition = registry[upstream.type]
      if (upstreamDefinition && !upstreamDefinition.outputs.includes(source.port)) {
        errors.push(`功能块 ${source.block} 不存在输出引脚 ${source.port}`)
      }
    }
  }
  if (!errors.length && hasFbdCycle(blocks, ids))
    errors.push('功能块图存在环，反馈必须使用锁存或定时功能块')
  return errors
}

function hasFbdCycle(blocks, ids) {
  const outgoing = new Map([...ids].map((id) => [id, []]))
  for (const block of blocks) {
    for (const source of Object.values(block.inputs ?? {})) {
      const parsed = parseSource(source)
      if (parsed?.kind === 'block' && outgoing.has(parsed.block))
        outgoing.get(parsed.block).push(block.id)
    }
  }
  const state = new Map()
  const visit = (id) => {
    if (state.get(id) === 'visiting') return true
    if (state.get(id) === 'done') return false
    state.set(id, 'visiting')
    for (const next of outgoing.get(id) ?? []) {
      if (visit(next)) return true
    }
    state.set(id, 'done')
    return false
  }
  return [...ids].some((id) => visit(id))
}

/** 拓扑排序：被引用的功能块先求值。存在环时抛出。 */
export function fbdOrder(sheet, registry = FBD_BLOCKS) {
  const errors = validateFbd(sheet, registry)
  if (errors.length) throw new Error(errors.join('；'))
  const blocks = sheet.blocks ?? []
  const indegree = new Map(blocks.map((block) => [block.id, 0]))
  const outgoing = new Map(blocks.map((block) => [block.id, []]))
  for (const block of blocks) {
    for (const source of Object.values(block.inputs ?? {})) {
      const parsed = parseSource(source)
      if (parsed?.kind !== 'block') continue
      indegree.set(block.id, (indegree.get(block.id) ?? 0) + 1)
      outgoing.get(parsed.block).push(block.id)
    }
  }
  const queue = [...indegree.entries()].filter(([, count]) => count === 0).map(([id]) => id)
  const order = []
  while (queue.length) {
    const id = queue.shift()
    order.push(id)
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) queue.push(next)
    }
  }
  return order
}

function extremum(values, pick) {
  const nums = values.map(toNumber).filter((n) => n !== null)
  return nums.length ? nums.reduce((acc, n) => pick(acc, n)) : null
}

/**
 * 定时功能块（IEC 61131-3 TON/TOF/TP）。
 * previous 是上一周期的状态（用于边沿判定与计时起点），inputs 是本周期输入；
 * 两者必须分开，合并后无法识别上升沿。
 */
function timerState(type, previous, inputs, now) {
  const preset = toNumber(inputs.PT) ?? 0
  const active = logic(inputs.IN)
  // 上一周期的 IN 未定义时视为断开：本次接通即为上升沿。
  const wasActive = previous.IN === undefined ? false : logic(previous.IN)
  if (type === 'TON') {
    // 接通延时：上升沿开始计时，输入保持则累计，断开立即复位。
    const since = active ? (previous.since ?? now) : null
    const et = active ? Math.max(0, now - since) : 0
    return { outputs: { Q: active && et >= preset, ET: et }, state: { IN: active, since } }
  }
  if (type === 'TOF') {
    // 断开延时：输入接通立刻输出并清除计时；随后按断开时刻计时。
    if (active) return { outputs: { Q: true, ET: 0 }, state: { IN: true, since: null } }
    const since = previous.since ?? now
    const et = Math.max(0, now - since)
    return { outputs: { Q: et < preset, ET: et }, state: { IN: false, since } }
  }
  // TP：仅上升沿触发，输出一个宽度为 PT 的脉冲；脉冲期间新的上升沿不延长脉冲。
  const rising = active && !wasActive
  let since = previous.since ?? null
  if (rising) since = now
  if (since === null) return { outputs: { Q: false, ET: 0 }, state: { IN: active, since: null } }
  const et = Math.max(0, now - since)
  const within = et < preset
  return { outputs: { Q: within, ET: et }, state: { IN: active, since: within ? since : null } }
}

function evaluateBlock(block, definition, args, state, now) {
  const type = block.type
  if (definition.custom) {
    const outputs = definition.body(args, state)
    return { outputs: { ...(outputs ?? {}) }, state }
  }
  if (definition.stateful) {
    if (['TON', 'TOF', 'TP'].includes(type)) {
      return timerState(type, state, args, now)
    }
    if (type === 'CTU') {
      const rising = logic(args.CU) && !state.CU
      let cv = state.CV ?? 0
      if (logic(args.R)) cv = 0
      else if (rising) cv += 1
      const pv = toNumber(args.PV) ?? 0
      return { outputs: { Q: cv >= pv, CV: cv }, state: { CU: logic(args.CU), CV: cv } }
    }
    if (type === 'CTD') {
      const rising = logic(args.CD) && !state.CD
      let cv = state.CV ?? toNumber(args.PV) ?? 0
      if (logic(args.LD)) cv = toNumber(args.PV) ?? 0
      else if (rising) cv -= 1
      return { outputs: { Q: cv <= 0, CV: cv }, state: { CD: logic(args.CD), CV: cv } }
    }
    if (type === 'CTUD') {
      // IEC 61131-3：CU 上升沿加、CD 上升沿减、R 复位为 0；QU = CV>=PV，QD = CV<=0。
      const up = logic(args.CU) && !state.CU
      const down = logic(args.CD) && !state.CD
      let cv = state.CV ?? 0
      if (logic(args.R)) cv = 0
      else if (up) cv += 1
      else if (down) cv -= 1
      const pv = toNumber(args.PV) ?? 0
      return {
        outputs: { QU: cv >= pv, QD: cv <= 0, CV: cv },
        state: { CU: logic(args.CU), CD: logic(args.CD), CV: cv }
      }
    }
    if (type === 'RS') {
      // 复位优先：S 与 R1 同时为真时复位。
      const q = logic(args.R1) ? false : logic(args.S) ? true : Boolean(state.Q1)
      return { outputs: { Q1: q }, state: { Q1: q } }
    }
    if (type === 'SR') {
      // 置位优先：S1 与 R 同时为真时置位。
      const q = logic(args.S1) ? true : logic(args.R) ? false : Boolean(state.Q1)
      return { outputs: { Q1: q }, state: { Q1: q } }
    }
  }
  switch (type) {
    case 'AND':
      return { outputs: { Q: logic(args.a) && logic(args.b) }, state: null }
    case 'OR':
      return { outputs: { Q: logic(args.a) || logic(args.b) }, state: null }
    case 'NOT':
      return { outputs: { Q: !logic(args.a) }, state: null }
    case 'XOR':
      return { outputs: { Q: logic(args.a) !== logic(args.b) }, state: null }
    case 'NAND':
      return { outputs: { Q: !(logic(args.a) && logic(args.b)) }, state: null }
    case 'NOR':
      return { outputs: { Q: !(logic(args.a) || logic(args.b)) }, state: null }
    case 'ADD':
      return { outputs: { Q: arithmetic(args.a, args.b, (a, b) => a + b) }, state: null }
    case 'SUB':
      return { outputs: { Q: arithmetic(args.a, args.b, (a, b) => a - b) }, state: null }
    case 'MUL':
      return { outputs: { Q: arithmetic(args.a, args.b, (a, b) => a * b) }, state: null }
    case 'DIV':
      return {
        outputs: { Q: arithmetic(args.a, args.b, (a, b) => (b === 0 ? null : a / b)) },
        state: null
      }
    case 'MOD':
      return {
        outputs: { Q: arithmetic(args.a, args.b, (a, b) => (b === 0 ? null : a % b)) },
        state: null
      }
    case 'ABS': {
      const a = toNumber(args.a)
      return { outputs: { Q: a === null ? null : Math.abs(a) }, state: null }
    }
    case 'MIN':
      return { outputs: { Q: extremum([args.a, args.b], Math.min) }, state: null }
    case 'MAX':
      return { outputs: { Q: extremum([args.a, args.b], Math.max) }, state: null }
    case 'MOVE':
      return { outputs: { Q: args.a ?? null }, state: null }
    case 'SEL':
      return { outputs: { Q: logic(args.g) ? (args.a ?? null) : (args.b ?? null) }, state: null }
    case 'LIMIT': {
      const value = toNumber(args.in) ?? null
      const min = toNumber(args.min)
      const max = toNumber(args.max)
      let result = value
      if (result !== null && min !== null) result = Math.max(min, result)
      if (result !== null && max !== null) result = Math.min(max, result)
      return { outputs: { Q: result }, state: null }
    }
    case 'GT':
      return { outputs: { Q: compare(args.a, args.b, (a, b) => a > b) }, state: null }
    case 'GE':
      return { outputs: { Q: compare(args.a, args.b, (a, b) => a >= b) }, state: null }
    case 'LT':
      return { outputs: { Q: compare(args.a, args.b, (a, b) => a < b) }, state: null }
    case 'LE':
      return { outputs: { Q: compare(args.a, args.b, (a, b) => a <= b) }, state: null }
    case 'EQ':
      return { outputs: { Q: equal(args.a, args.b) }, state: null }
    case 'NE':
      return { outputs: { Q: !equal(args.a, args.b) }, state: null }
    default:
      return { outputs: { Q: null }, state: null }
  }
}

function arithmetic(a, b, apply) {
  const left = toNumber(a)
  const right = toNumber(b)
  if (left === null || right === null) return null
  const result = apply(left, right)
  return result === null || Number.isFinite(result) ? result : null
}

function compare(a, b, apply) {
  const left = toNumber(a)
  const right = toNumber(b)
  if (left === null || right === null) return false
  return apply(left, right)
}

function equal(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') return logic(a) === logic(b)
  const left = toNumber(a)
  const right = toNumber(b)
  if (left !== null && right !== null) return left === right
  return a === b
}

/**
 * 功能块图求值：按拓扑序计算，返回每个功能块的输出与更新后的状态。
 * tags 是外部变量表；now 用于定时/计数功能块的时间基准。
 */
export function evaluateFbd(sheet, tags = {}, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const registry = options.registry ?? FBD_BLOCKS
  const order = fbdOrder(sheet, registry)
  const byId = new Map((sheet.blocks ?? []).map((block) => [block.id, block]))
  const outputs = {}
  const state = {}
  for (const id of order) {
    const block = byId.get(id)
    const definition = registry[block.type]
    const args = {}
    for (const port of definition.inputs) {
      const source = parseSource(block.inputs?.[port])
      if (source.kind === 'tag') args[port] = tags[source.tag] ?? null
      else if (source.kind === 'constant') args[port] = source.value
      else args[port] = outputs[source.block]?.[source.port] ?? null
    }
    const previous = options.state?.[id] ?? {}
    const result = evaluateBlock(block, definition, args, previous, now)
    outputs[id] = result.outputs
    if (result.state) state[id] = result.state
  }
  return { outputs, state }
}

// ---- 顺序功能图（SFC） ----

/** SFC 步类型与分支类型（白皮书：选择分支、并行分支、跳转）。 */
export const SFC_STEP_TYPES = { INITIAL: 'INITIAL', NORMAL: 'NORMAL' }
export const SFC_BRANCH_TYPES = { SELECT: 'SELECT', PARALLEL: 'PARALLEL' }

/**
 * 校验顺序功能图：步唯一、有且仅有一个初始步、转换端点存在、条件可解析。
 * 分支用 branchId 归组：同一 branchId 的多个转换构成一次分叉。
 */
export function validateSfc(chart) {
  const errors = []
  const steps = chart?.steps ?? []
  const ids = new Set()
  let initialCount = 0
  for (const step of steps) {
    if (!step?.id) {
      errors.push('步缺少 id')
      continue
    }
    if (ids.has(step.id)) errors.push(`步 id 重复：${step.id}`)
    ids.add(step.id)
    if (step.type === SFC_STEP_TYPES.INITIAL) initialCount += 1
    if (step.type && !Object.values(SFC_STEP_TYPES).includes(step.type)) {
      errors.push(`未知步类型：${step.type}`)
    }
  }
  if (steps.length && initialCount !== 1) errors.push('顺序功能图必须且只能有一个初始步')
  const transitions = chart?.transitions ?? []
  const branchIds = new Set()
  for (const transition of transitions) {
    if (!transition?.id) errors.push('转换缺少 id')
    if (!ids.has(transition.from)) errors.push(`转换起点不存在：${transition.from}`)
    if (transition.to !== null && transition.to !== undefined && !ids.has(transition.to)) {
      errors.push(`转换终点不存在：${transition.to}`)
    }
    if (typeof transition.condition !== 'string' || !transition.condition.trim()) {
      errors.push(`转换 ${transition.id ?? ''} 缺少条件表达式`)
    }
    if (transition.branchId) {
      branchIds.add(transition.branchId)
      if (
        transition.branchType &&
        !Object.values(SFC_BRANCH_TYPES).includes(transition.branchType)
      ) {
        errors.push(`未知分支类型：${transition.branchType}`)
      }
    }
  }
  // 选择分支必须带优先级，否则并行按声明顺序、选择按优先级取第一条为真的转换。
  for (const branchId of branchIds) {
    const members = transitions.filter((item) => item.branchId === branchId)
    if (members.some((item) => item.branchType === SFC_BRANCH_TYPES.SELECT)) {
      const priorities = members.filter((item) => item.branchType === SFC_BRANCH_TYPES.SELECT)
      if (priorities.some((item) => !Number.isFinite(Number(item.priority)))) {
        errors.push(`选择分支 ${branchId} 的每条转换都需要优先级`)
      }
    }
  }
  return errors
}

/** 条件表达式求值：'tag > 5' 形式，支持 && || 与比较运算符。 */
export function evaluateCondition(expression, tags = {}) {
  const text = String(expression ?? '').trim()
  if (!text) return false
  const clauses = text
    .split('||')
    .map((part) => part.trim())
    .filter(Boolean)
  return clauses.some((clause) =>
    clause
      .split('&&')
      .map((part) => part.trim())
      .every((part) => singleCondition(part, tags))
  )
}

function singleCondition(clause, tags) {
  if (clause === 'TRUE' || clause === 'true') return true
  if (clause === 'FALSE' || clause === 'false') return false
  const match = /^#?([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|==|!=|>|<)\s*(.+)$/.exec(clause)
  if (!match) return logic(tags[clause.replace(/^#/, '')])
  const [, name, operator, raw] = match
  const leftRaw = tags[name]
  const rightRaw = raw.trim().replace(/^['"]|['"]$/g, '')
  if (operator === '==')
    return equal(leftRaw, /^-?\d+(\.\d+)?$/.test(rightRaw) ? Number(rightRaw) : rightRaw)
  if (operator === '!=')
    return !equal(leftRaw, /^-?\d+(\.\d+)?$/.test(rightRaw) ? Number(rightRaw) : rightRaw)
  return compare(
    leftRaw,
    rightRaw,
    {
      '>': (a, b) => a > b,
      '<': (a, b) => a < b,
      '>=': (a, b) => a >= b,
      '<=': (a, b) => a <= b
    }[operator]
  )
}

/**
 * 推进顺序功能图。
 * 支持单步模式（singleStep 每次只走一条转换）、单步循环、超时报警与跳转。
 * 返回新的活动步集合、本周期动作与告警。
 */
export function advanceSfc(chart, options = {}) {
  const errors = validateSfc(chart)
  if (errors.length) throw new Error(errors.join('；'))
  const tags = options.tags ?? {}
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const previous = options.state ?? { active: [], since: {}, alarms: {} }
  const activeInput = options.active
  const active =
    Array.isArray(activeInput) && activeInput.length
      ? [...activeInput]
      : [...(previous.active ?? [])]
  if (!active.length) {
    const initial = (chart.steps ?? []).find((step) => step.type === SFC_STEP_TYPES.INITIAL)
    if (initial) active.push(initial.id)
  }
  const since = { ...(previous.since ?? {}) }
  for (const id of active) since[id] ??= now
  // 离开的步清掉计时，避免再次进入时沿用旧的超时基准。
  for (const id of Object.keys(since)) {
    if (!active.includes(id)) delete since[id]
  }
  const alarms = { ...(previous.alarms ?? {}) }
  const raised = []
  const stepsById = new Map((chart.steps ?? []).map((step) => [step.id, step]))
  for (const id of active) {
    const timeout = Number(stepsById.get(id)?.timeoutMillis)
    if (!Number.isFinite(timeout) || timeout <= 0) continue
    if (now - since[id] < timeout) continue
    if (alarms[id]) continue
    alarms[id] = true
    raised.push({
      step: id,
      name: stepsById.get(id)?.name ?? id,
      kind: 'TIMEOUT',
      timeoutMillis: timeout
    })
  }

  const limit = options.singleStep ? 1 : Math.max(1, Number(options.maxSteps) || 64)
  const fired = []
  for (let index = 0; index < limit; index += 1) {
    const firedNow = takeTransitions(chart, active, tags)
    if (!firedNow.length) break
    for (const transition of firedNow) {
      const fromIndex = active.indexOf(transition.from)
      if (fromIndex >= 0) active.splice(fromIndex, 1)
      if (
        transition.to !== null &&
        transition.to !== undefined &&
        !active.includes(transition.to)
      ) {
        active.push(transition.to)
        since[transition.to] = now
        delete alarms[transition.to]
      }
      fired.push({
        id: transition.id,
        from: transition.from,
        to: transition.to ?? null,
        condition: transition.condition
      })
    }
    active.sort()
  }

  const actions = []
  for (const id of active) {
    const step = stepsById.get(id)
    for (const action of step?.actions ?? []) {
      actions.push({ step: id, ...action })
    }
  }
  return { active, since, alarms, fired, actions, alarmsRaised: raised }
}

/** 取本周期可执行的转换：选择分支按优先级取第一条为真的；并行分支全部执行。 */
function takeTransitions(chart, active, tags) {
  const candidates = (chart.transitions ?? []).filter((transition) =>
    active.includes(transition.from)
  )
  const byBranch = new Map()
  const plain = []
  for (const transition of candidates) {
    if (!transition.branchId) plain.push(transition)
    else {
      byBranch.set(transition.branchId, [...(byBranch.get(transition.branchId) ?? []), transition])
    }
  }
  const fired = []
  const evaluate = (transition) => evaluateCondition(transition.condition, tags)
  // 同一分支内：选择分支按优先级取一条，并行分支全取。
  for (const members of byBranch.values()) {
    const parallel = members.some((item) => item.branchType === SFC_BRANCH_TYPES.PARALLEL)
    if (parallel) {
      fired.push(...members.filter(evaluate))
      continue
    }
    const ordered = [...members].sort(
      (left, right) => Number(left.priority ?? 0) - Number(right.priority ?? 0)
    )
    const hit = ordered.find(evaluate)
    if (hit) fired.push(hit)
  }
  // 未归组的转换按声明顺序，每个活动步只取第一条为真的，避免一步同时走出两条。
  const takenSources = new Set(fired.map((item) => item.from))
  for (const transition of plain) {
    if (takenSources.has(transition.from)) continue
    if (!evaluate(transition)) continue
    fired.push(transition)
    takenSources.add(transition.from)
  }
  return fired
}
