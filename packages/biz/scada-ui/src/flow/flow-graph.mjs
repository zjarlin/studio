// 流程编排的纯逻辑内核：节点目录、图校验、连线几何与不可变编辑操作。
// 不接触 DOM、Leafer 或后端；画布组件只消费这里的结构，便于独立测试。
import { layoutDag } from '../../../../common/canvas-kernel/src/layout/dag-layout.mjs'

/** 与后端 ScadaFlowNodeType 对齐的节点类型；新增类型必须同时更新后端枚举与画布渲染。 */
export const FLOW_NODE_TYPES = {
  INJECT: 'INJECT',
  INTERVAL: 'INTERVAL',
  CONDITION: 'CONDITION',
  FUNCTION: 'FUNCTION',
  DEVICE_READ: 'DEVICE_READ',
  DEVICE_WRITE: 'DEVICE_WRITE',
  DELAY: 'DELAY',
  LOG: 'LOG',
  WS_OUT: 'WS_OUT',
  SCREEN_ACTION: 'SCREEN_ACTION'
}

/** 左侧调色板分组：数据来源、处理、设备、输出。 */
export const FLOW_CATEGORIES = [
  { value: 'source', label: '数据来源' },
  { value: 'process', label: '数据处理' },
  { value: 'device', label: '设备读写' },
  { value: 'output', label: '输出' }
]

/**
 * 节点目录：label 用于调色板与画布，category 决定分组，
 * fields 声明属性面板可编辑字段，inputs/outputs 声明连线端口。
 */
export const FLOW_NODE_CATALOG = {
  INJECT: {
    label: '注入',
    category: 'source',
    color: '#38bdf8',
    inputs: [],
    outputs: ['out'],
    fields: [
      { key: 'variable', label: '变量名', kind: 'text', placeholder: '如 temperature' },
      { key: 'value', label: '值', kind: 'text', placeholder: '字面量或变量引用' }
    ]
  },
  INTERVAL: {
    label: '定时',
    category: 'source',
    color: '#38bdf8',
    inputs: [],
    outputs: ['out'],
    fields: [{ key: 'millis', label: '周期毫秒', kind: 'number', placeholder: '1000' }]
  },
  CONDITION: {
    label: '条件',
    category: 'process',
    color: '#a78bfa',
    inputs: ['in'],
    outputs: ['true', 'false'],
    fields: [{ key: 'expression', label: '表达式', kind: 'text', placeholder: '如 temperature > 80' }]
  },
  FUNCTION: {
    label: '函数',
    category: 'process',
    color: '#a78bfa',
    inputs: ['in'],
    outputs: ['out'],
    fields: [
      { key: 'expression', label: '表达式', kind: 'text', placeholder: '如 level * 2' },
      { key: 'output', label: '输出变量', kind: 'text', placeholder: 'value' }
    ]
  },
  DEVICE_READ: {
    label: '设备读取',
    category: 'device',
    color: '#34d399',
    inputs: ['in'],
    outputs: ['out'],
    fields: [
      { key: 'deviceId', label: '设备 ID', kind: 'text', placeholder: 'iot_device 主键' },
      { key: 'propertyKey', label: '属性 Key', kind: 'text', placeholder: '物模型属性 key' },
      { key: 'output', label: '输出变量', kind: 'text', placeholder: '默认属性 Key' }
    ]
  },
  DEVICE_WRITE: {
    label: '设备写入',
    category: 'device',
    color: '#34d399',
    inputs: ['in'],
    outputs: ['out'],
    fields: [
      { key: 'deviceId', label: '设备 ID', kind: 'text', placeholder: 'iot_device 主键' },
      { key: 'propertyKey', label: '属性 Key', kind: 'text', placeholder: '物模型属性 key' },
      { key: 'value', label: '写入值', kind: 'text', placeholder: '字面量或变量引用' }
    ]
  },
  DELAY: {
    label: '延迟',
    category: 'process',
    color: '#a78bfa',
    inputs: ['in'],
    outputs: ['out'],
    fields: [{ key: 'millis', label: '延迟毫秒', kind: 'number', placeholder: '1000' }]
  },
  LOG: {
    label: '日志',
    category: 'output',
    color: '#fbbf24',
    inputs: ['in'],
    outputs: ['out'],
    fields: [
      { key: 'level', label: '日志级别', kind: 'select', options: ['INFO', 'WARN', 'ERROR'] },
      { key: 'message', label: '日志内容', kind: 'textarea' }
    ]
  },
  WS_OUT: {
    label: '实时输出',
    category: 'output',
    color: '#fbbf24',
    inputs: ['in'],
    outputs: ['out'],
    fields: [{ key: 'variable', label: '变量名', kind: 'text', placeholder: 'value' }]
  },
  SCREEN_ACTION: {
    label: '画面动作',
    category: 'output',
    color: '#fbbf24',
    inputs: ['in'],
    outputs: ['out'],
    fields: [{ key: 'screenKey', label: '画面 Key', kind: 'text' }]
  }
}

/** 画布节点尺寸：连线几何与命中区域共用同一份，避免两处漂移。 */
export const FLOW_NODE_SIZE = { width: 156, height: 64 }

/** 端口在节点坐标系中的位置；in 在左侧居中，其余按输出序号分布在右侧。 */
export function portPosition(node, port) {
  const { width, height } = FLOW_NODE_SIZE
  if (port === 'in') {
    return { x: node.positionX, y: node.positionY + height / 2 }
  }
  const outputs = FLOW_NODE_CATALOG[node.type]?.outputs ?? []
  const index = Math.max(0, outputs.indexOf(port))
  const count = Math.max(1, outputs.length)
  return {
    x: node.positionX + width,
    y: node.positionY + (height * (index + 1)) / (count + 1)
  }
}

/** 三次贝塞尔连线路径：水平出入，便于阅读从左到右的数据流。 */
export function connectionPath(from, to) {
  const start = portPosition(from, 'out')
  const end = portPosition(to, 'in')
  const dx = Math.max(40, Math.abs(end.x - start.x) / 2)
  return `M ${start.x} ${start.y} C ${start.x + dx} ${start.y} ${end.x - dx} ${end.y} ${end.x} ${end.y}`
}

/** 目录字段声明用于属性面板；未知类型返回空，避免面板崩溃。 */
export function nodeFields(type) {
  return FLOW_NODE_CATALOG[type]?.fields ?? []
}

/** 节点显示名：目录标签优先，未知类型回退到类型本身。 */
export function nodeLabel(type) {
  return FLOW_NODE_CATALOG[type]?.label ?? type
}

let sequence = 0

/** 生成稳定的节点标识；前缀取自类型，便于日志排查。 */
export function nextNodeId(type) {
  sequence += 1
  return `${String(type).toLowerCase()}-${Date.now()}-${sequence}`
}

/** 生成稳定连线标识，去重时用它比较端点。 */
export function connectionKey(fromNodeId, fromPort, toNodeId, toPort) {
  return `${fromNodeId}:${fromPort}->${toNodeId}:${toPort}`
}

/** 创建节点，坐标为画布落点；config 只填目录声明的字段默认值。 */
export function createNode(type, options = {}) {
  if (!FLOW_NODE_CATALOG[type]) {
    throw new Error(`未知流程节点类型：${type}`)
  }
  return {
    nodeId: options.nodeId ?? nextNodeId(type),
    type,
    name: options.name ?? nodeLabel(type),
    positionX: Math.round(options.x ?? 0),
    positionY: Math.round(options.y ?? 0),
    config: { ...(options.config ?? {}) }
  }
}

/** 空文档：新建流程时使用，变量列表与后端契约保持一致。 */
export function emptyFlowDocument() {
  return { version: 1, nodes: [], connections: [], variables: [] }
}

/** 归一化外部文档：补齐缺失字段并丢弃端点不存在的悬空连线。 */
export function normalizeFlowDocument(document) {
  const nodes = (document?.nodes ?? []).map((node) => ({
    nodeId: node.nodeId,
    type: node.type,
    name: node.name ?? nodeLabel(node.type),
    positionX: Number(node.positionX ?? 0),
    positionY: Number(node.positionY ?? 0),
    config: { ...(node.config ?? {}) }
  }))
  const ids = new Set(nodes.map((node) => node.nodeId))
  const connections = (document?.connections ?? []).filter(
    (connection) => ids.has(connection.fromNodeId) && ids.has(connection.toNodeId)
  )
  return { version: document?.version ?? 1, nodes, connections, variables: document?.variables ?? [] }
}

/**
 * 图校验：未知类型、重复标识、悬空连线与有向环都会报错。
 * 返回中文错误列表，空数组表示可保存。
 */
export function validateFlowDocument(document) {
  const errors = []
  const nodes = document?.nodes ?? []
  const seen = new Set()
  for (const node of nodes) {
    if (!node?.nodeId) {
      errors.push('节点缺少标识')
      continue
    }
    if (seen.has(node.nodeId)) {
      errors.push(`节点标识重复：${node.nodeId}`)
    }
    seen.add(node.nodeId)
    if (!FLOW_NODE_CATALOG[node.type]) {
      errors.push(`未知节点类型：${node.type}`)
    }
  }
  const connections = document?.connections ?? []
  for (const connection of connections) {
    if (!seen.has(connection.fromNodeId) || !seen.has(connection.toNodeId)) {
      errors.push(`连线端点不存在：${connection.fromNodeId} -> ${connection.toNodeId}`)
    }
  }
  if (errors.length === 0 && hasCycle(nodes, connections)) {
    errors.push('流程存在环，数据流必须是有向无环图')
  }
  return errors
}

/** 有向环检测：深度优先三色标记。 */
function hasCycle(nodes, connections) {
  const outgoing = new Map()
  for (const node of nodes) {
    outgoing.set(node.nodeId, [])
  }
  for (const connection of connections) {
    outgoing.get(connection.fromNodeId)?.push(connection.toNodeId)
  }
  const state = new Map()
  const visit = (id) => {
    const current = state.get(id)
    if (current === 'visiting') {
      return true
    }
    if (current === 'done') {
      return false
    }
    state.set(id, 'visiting')
    for (const next of outgoing.get(id) ?? []) {
      if (visit(next)) {
        return true
      }
    }
    state.set(id, 'done')
    return false
  }
  for (const node of nodes) {
    if (visit(node.nodeId)) {
      return true
    }
  }
  return false
}

/** 移动节点并返回新文档；不修改入参，便于撤销栈保存快照。 */
export function moveNode(document, nodeId, x, y) {
  return {
    ...document,
    nodes: (document.nodes ?? []).map((node) =>
      node.nodeId === nodeId
        ? { ...node, positionX: Math.round(x), positionY: Math.round(y) }
        : node
    )
  }
}

/** 更新节点配置字段，保留未声明的自定义键。 */
export function updateNodeConfig(document, nodeId, patch) {
  return {
    ...document,
    nodes: (document.nodes ?? []).map((node) =>
      node.nodeId === nodeId ? { ...node, config: { ...node.config, ...patch } } : node
    )
  }
}

/** 重命名节点。 */
export function renameNode(document, nodeId, name) {
  return {
    ...document,
    nodes: (document.nodes ?? []).map((node) =>
      node.nodeId === nodeId ? { ...node, name } : node
    )
  }
}

/**
 * 添加连线：拒绝自连、重复端点与成环，返回 { document, error }。
 * 只改文档、不抛异常，便于 UI 直接展示拒绝原因。
 */
export function addConnection(document, fromNodeId, fromPort, toNodeId, toPort) {
  if (fromNodeId === toNodeId) {
    return { document, error: '不能连接到自身' }
  }
  const key = connectionKey(fromNodeId, fromPort, toNodeId, toPort)
  const exists = (document.connections ?? []).some(
    (item) => connectionKey(item.fromNodeId, item.fromPort, item.toNodeId, item.toPort) === key
  )
  if (exists) {
    return { document, error: '连线已存在' }
  }
  const candidate = {
    ...document,
    connections: [
      ...(document.connections ?? []),
      { connectionId: key, fromNodeId, fromPort, toNodeId, toPort }
    ]
  }
  if (hasCycle(candidate.nodes ?? [], candidate.connections)) {
    return { document, error: '该连线会形成环' }
  }
  return { document: candidate, error: null }
}

/** 删除节点：同时清理其所有连线。 */
export function removeNode(document, nodeId) {
  return {
    ...document,
    nodes: (document.nodes ?? []).filter((node) => node.nodeId !== nodeId),
    connections: (document.connections ?? []).filter(
      (connection) =>
        connection.fromNodeId !== nodeId && connection.toNodeId !== nodeId
    )
  }
}

/** 删除单条连线。 */
export function removeConnection(document, connectionId) {
  return {
    ...document,
    connections: (document.connections ?? []).filter(
      (connection) => connection.connectionId !== connectionId
    )
  }
}

/** 端口悬停命中：按画布坐标找出最近的端口，用于拖拽连线吸附。 */
export function nearestPort(document, x, y, radius = 18) {
  let best = null
  for (const node of document.nodes ?? []) {
    for (const port of ['in', ...(FLOW_NODE_CATALOG[node.type]?.outputs ?? [])]) {
      const point = portPosition(node, port)
      const distance = Math.hypot(point.x - x, point.y - y)
      if (distance <= radius && (!best || distance < best.distance)) {
        best = { nodeId: node.nodeId, port, distance }
      }
    }
  }
  return best
}

/** 依据节点与端口计算所有连线的路径，画布与导出共用。 */
export function flowConnectionPaths(document) {
  const byId = new Map((document.nodes ?? []).map((node) => [node.nodeId, node]))
  const paths = []
  for (const connection of document.connections ?? []) {
    const from = byId.get(connection.fromNodeId)
    const to = byId.get(connection.toNodeId)
    if (!from || !to) {
      continue
    }
    paths.push({
      connectionId: connection.connectionId,
      path: connectionPath(from, to)
    })
  }
  return paths
}

/**
 * 自动布局：把当前流程按有向无环图分层重排，返回新文档（不可变）。
 * 复用画布内核的纯函数 layoutDag；只改坐标，不改连接与配置。
 */
export function applyAutoLayout(document, options = {}) {
  const nodes = document?.nodes ?? []
  const edges = (document?.connections ?? []).map((connection) => ({
    from: connection.fromNodeId,
    to: connection.toNodeId
  }))
  const { positions } = layoutDag({ nodes: nodes.map((node) => ({ id: node.nodeId })), edges }, options)
  let next = document
  for (const node of nodes) {
    const point = positions[node.nodeId]
    if (point) {
      next = moveNode(next, node.nodeId, point.x, point.y)
    }
  }
  return next
}
