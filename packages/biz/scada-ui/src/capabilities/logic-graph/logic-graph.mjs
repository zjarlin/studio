// 窗口逻辑图（白皮书 §5.7.4）：以图形方式（节点 + 连线）描述画面级逻辑，
// 无需编写脚本即可实现实时查询、历史查询、报警查询、表格样式变换与统计。
// 纯求值逻辑，不接触 DOM。

/** 节点类型：源（取数）、变换、动作（作用到画面对象）。 */
export const NODE_TYPES = {
  REALTIME_QUERY: 'realtimeQuery',
  HISTORY_QUERY: 'historyQuery',
  ALARM_QUERY: 'alarmQuery',
  STATISTIC: 'statistic',
  COMPARE: 'compare',
  TABLE_RESTYLE: 'tableRestyle',
  SET_VISIBILITY: 'setVisibility'
}

const OPERATORS = {
  GT: (a, b) => Number(a) > Number(b),
  GE: (a, b) => Number(a) >= Number(b),
  LT: (a, b) => Number(a) < Number(b),
  LE: (a, b) => Number(a) <= Number(b),
  EQ: (a, b) => a === b || Number(a) === Number(b),
  NE: (a, b) => !(a === b || Number(a) === Number(b))
}

const AGGREGATORS = {
  SUM: (values) => {
    const nums = numbers(values)
    return nums.length ? nums.reduce((acc, n) => acc + n, 0) : null
  },
  AVG: (values) => {
    const nums = numbers(values)
    return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null
  },
  // 极值：在数值数组上逐项比较，避免把整个数组当成单参数。
  MAX: (values) => extremum(values, Math.max),
  MIN: (values) => extremum(values, Math.min),
  COUNT: (values) => numbers(values).length,
  LAST: (values) => (values?.length ? values[values.length - 1] : null)
}

function numbers(values) {
  return (values ?? []).map(Number).filter((n) => Number.isFinite(n))
}

function reduce(values, fn) {
  const nums = numbers(values)
  return nums.length ? nums.reduce(fn) : null
}

function extremum(values, pick) {
  const nums = numbers(values)
  return nums.length ? nums.reduce((acc, n) => pick(acc, n)) : null
}

/** 校验图：节点唯一、连线端点存在、无环。返回错误列表（空即合法）。 */
export function validateGraph(graph) {
  const errors = []
  const ids = new Set()
  for (const node of graph?.nodes ?? []) {
    if (!node?.id) errors.push('节点缺少 id')
    else if (ids.has(node.id)) errors.push(`节点 id 重复：${node.id}`)
    else ids.add(node.id)
    if (node && !Object.values(NODE_TYPES).includes(node.type))
      errors.push(`未知节点类型：${node?.type}`)
  }
  for (const link of graph?.links ?? []) {
    if (!ids.has(link?.from)) errors.push(`连线起点不存在：${link?.from}`)
    if (!ids.has(link?.to)) errors.push(`连线终点不存在：${link?.to}`)
  }
  if (!errors.length && hasCycle(graph, ids)) errors.push('逻辑图存在环')
  return errors
}

function hasCycle(graph, ids) {
  const outgoing = new Map()
  for (const id of ids) outgoing.set(id, [])
  for (const link of graph?.links ?? []) outgoing.get(link.from)?.push(link.to)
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
  for (const id of ids) {
    if (visit(id)) return true
  }
  return false
}

/** 拓扑排序；存在环时抛出。 */
export function topoOrder(graph) {
  const errors = validateGraph(graph)
  if (errors.length) throw new Error(errors.join('；'))
  const indegree = new Map()
  const outgoing = new Map()
  for (const node of graph.nodes) {
    indegree.set(node.id, 0)
    outgoing.set(node.id, [])
  }
  for (const link of graph.links ?? []) {
    indegree.set(link.to, (indegree.get(link.to) ?? 0) + 1)
    outgoing.get(link.from).push(link.to)
  }
  const queue = [...indegree.entries()].filter(([, n]) => n === 0).map(([id]) => id)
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

/** 求值单个节点：inputs 为上游输出（数组）。 */
export function evaluateNode(node, inputs, context = {}) {
  const upstream = (inputs ?? []).flat()
  switch (node.type) {
    case NODE_TYPES.REALTIME_QUERY:
    case NODE_TYPES.HISTORY_QUERY: {
      // 取数节点：从上下文数据源按 key 取值，返回数组（保持形状，供下游聚合）。
      const source = context?.samples?.[node.key] ?? []
      return Array.isArray(source) ? source : [source]
    }
    case NODE_TYPES.ALARM_QUERY: {
      const alarms = context?.alarms ?? []
      const filtered = node.level ? alarms.filter((alarm) => alarm?.level === node.level) : alarms
      return [filtered.length]
    }
    case NODE_TYPES.STATISTIC: {
      const fn = AGGREGATORS[node.function ?? 'SUM']
      if (!fn) return [null]
      return [fn(upstream)]
    }
    case NODE_TYPES.COMPARE: {
      const fn = OPERATORS[node.operator ?? 'GT']
      const left = upstream[0]
      const right = node.value !== undefined ? node.value : upstream[1]
      if (!fn) return [null]
      return [fn(left, right)]
    }
    case NODE_TYPES.TABLE_RESTYLE:
      // 表格样式变换：把某个值映射为样式标记；上游真值决定是否应用。
      return [{ target: node.target, style: node.style, active: Boolean(upstream[0]) }]
    case NODE_TYPES.SET_VISIBILITY:
      return [{ target: node.target, visible: Boolean(upstream[0]) }]
    default:
      return [null]
  }
}

/** 整图求值：按拓扑序计算，返回每个节点的输出与最终动作列表。 */
export function evaluateGraph(graph, context = {}) {
  const order = topoOrder(graph)
  const incoming = new Map()
  for (const node of graph.nodes) incoming.set(node.id, [])
  for (const link of graph.links ?? []) incoming.get(link.to)?.push(link.from)
  const outputs = new Map()
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const actions = []
  for (const id of order) {
    const node = byId.get(id)
    const inputs = (incoming.get(id) ?? []).map((from) => outputs.get(from) ?? [])
    const output = evaluateNode(node, inputs, context)
    outputs.set(id, output)
    if (node.type === NODE_TYPES.TABLE_RESTYLE && output[0]?.active)
      actions.push({ kind: 'restyle', ...output[0] })
    if (node.type === NODE_TYPES.SET_VISIBILITY && output[0]?.visible)
      actions.push({ kind: 'visibility', ...output[0] })
  }
  return { outputs: Object.fromEntries(outputs), actions }
}
