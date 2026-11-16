import { Editor, NodeInterface, defineNode } from '@baklavajs/core'
import { DependencyEngine } from '@baklavajs/engine'
import { FBD_BLOCKS, blockType, validateDataGraph } from '@scada-kernel/graphics/fbd/model.mjs'

const invalid = (status, quality = status, sampledAt) => ({
  status,
  quality,
  sampledAt
})
const missing = () => invalid('missing')
const operations = {
  add: ({ a, b }) => a + b,
  subtract: ({ a, b }) => a - b,
  multiply: ({ a, b }) => a * b,
  divide: ({ a, b }) => (b === 0 ? NaN : a / b),
  clamp: ({ value, min, max }) => (min > max ? NaN : Math.min(max, Math.max(min, value))),
  greater: ({ a, b }) => a > b,
  and: ({ a, b }) => a && b,
  or: ({ a, b }) => a || b,
  not: ({ value }) => !value,
  select: ({ condition, yes, no }) => (condition ? yes : no)
}

function calculate(type, node, inputs, context) {
  if (type === 'source') {
    const reading = context.readings[node.id]
    if (!reading || reading.status === 'unbound') {
      return missing()
    }
    return {
      status: reading.status,
      value: reading.status === 'good' ? reading.value : undefined,
      quality: reading.quality,
      sampledAt: reading.sampledAt
    }
  }
  if (type === 'constant' || type === 'boolean') {
    return {
      status: 'good',
      quality: 'good',
      value: node.config?.value ?? (type === 'boolean' ? false : 0),
      sampledAt: context.now
    }
  }
  const packets = Object.values(inputs)
  const failed = packets.find((packet) => packet.status !== 'good')
  if (failed) {
    return invalid(failed.status, failed.quality, failed.sampledAt)
  }
  const sampledAt = Math.min(...packets.map((packet) => packet.sampledAt ?? context.now))
  const values = Object.fromEntries(
    Object.entries(inputs).map(([key, packet]) => [key, packet.value])
  )
  for (const [key, expected] of Object.entries(FBD_BLOCKS[type].inputs)) {
    if (
      expected !== 'any' &&
      (typeof values[key] !== expected || (expected === 'number' && !Number.isFinite(values[key])))
    ) {
      return invalid('bad', 'fbd.typeMismatch', sampledAt)
    }
  }
  const value = operations[type](values)
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return invalid('bad', 'fbd.invalidResult', sampledAt)
  }
  return { status: 'good', quality: 'good', value, sampledAt }
}

// 引擎只接收宿主采样快照；没有网络、定时器、设备写入或 Vue/Leafer 依赖。
export function createDataflow(scene) {
  validateDataGraph(scene)
  const editor = new Editor()
  const engine = new DependencyEngine(editor)
  const instances = new Map()
  for (const node of scene.nodes.filter((entry) => blockType(entry))) {
    const type = blockType(node)
    const definition = FBD_BLOCKS[type]
    const Block = defineNode({
      type: node.id,
      inputs: Object.fromEntries(
        Object.keys(definition.inputs).map((key) => [key, () => new NodeInterface(key, missing())])
      ),
      outputs: { out: () => new NodeInterface('out', missing()) },
      calculate(inputs, { globalValues }) {
        return { out: calculate(type, node, inputs, globalValues) }
      }
    })
    editor.registerNodeType(Block)
    const instance = new Block()
    editor.graph.addNode(instance)
    instances.set(node.id, instance)
  }
  for (const line of scene.connections.filter((entry) => entry.kind === 'data')) {
    const target = instances.get(line.to.node)
    if (target) {
      const connection = editor.graph.addConnection(
        instances.get(line.from.node).outputs.out,
        target.inputs[line.to.port]
      )
      if (!connection) {
        throw new Error('fbd.invalidConnection')
      }
    }
  }
  return {
    async run(readings = {}, now = Date.now()) {
      const result = await engine.runOnce({ readings, now })
      const blocks = Object.fromEntries(
        [...instances].map(([id, node]) => [id, result?.get(node.id)?.get('out') ?? missing()])
      )
      const outputs = {}
      for (const line of scene.connections.filter(
        (entry) => entry.kind === 'data' && !instances.has(entry.to.node)
      )) {
        const packet = blocks[line.from.node]
        const property = line.to.port.slice(5)
        const expected = { fillFraction: 'number', state: 'boolean', speed: 'number' }[property]
        const valid =
          packet.status !== 'good' ||
          !expected ||
          (typeof packet.value === expected &&
            (expected !== 'number' || Number.isFinite(packet.value)))
        const value = valid ? packet : invalid('bad', 'fbd.typeMismatch', packet.sampledAt)
        outputs[line.to.node] ??= {}
        outputs[line.to.node][property] = value
      }
      return { blocks, outputs }
    }
  }
}
