import { blockType } from './model.mjs'
import { formatShapeOutput } from '../runtime.mjs'

// 运行投影只改副本；逻辑节点和数据线仍保存在设计文档中，返回设计态即可恢复。
export function dataflowPresentation(scene, result, statusText) {
  const targets = new Map()
  for (const line of scene.connections.filter((entry) => entry.kind === 'data')) {
    const property = line.to.port.slice(5)
    if (line.to.port.startsWith('data:')) {
      targets.set(line.to.node, {
        ...targets.get(line.to.node),
        [property]: result.outputs[line.to.node]?.[property] ?? {
          status: 'missing'
        }
      })
    }
  }
  function display(node) {
    const outputs = targets.get(node.id)
    if (!outputs) {
      return node
    }
    const next = { ...node }
    const failed = Object.values(outputs).find((packet) => packet.status !== 'good')
    next.quality = failed?.quality ?? failed?.status ?? 'good'
    if ('symbol' in node) {
      next.state = failed ? 'offline' : 'idle'
    }
    if (outputs.value) {
      const packet = outputs.value
      next.value = packet.status === 'good' ? packet.value : undefined
      const formatted =
        packet.status === 'good'
          ? formatShapeOutput(packet.value, node.output)
          : { text: statusText(packet.status) }
      if (node.kind === 'text') {
        next.text = formatted.text
      } else if ('symbol' in node) {
        next.label = node.label + ' · ' + formatted.text
      }
    }
    if (outputs.fillFraction) {
      const packet = outputs.fillFraction
      next.fillFraction =
        packet.status === 'good' ? Math.max(0, Math.min(1, packet.value)) : undefined
    }
    if (outputs.state) {
      const packet = outputs.state
      next.state = packet.status === 'good' ? (packet.value ? 'running' : 'idle') : 'offline'
    }
    return next
  }
  return {
    ...scene,
    nodes: scene.nodes.filter((node) => !blockType(node)).map(display),
    shapes: (scene.shapes ?? []).map(display),
    connections: scene.connections.filter((line) => line.kind !== 'data')
  }
}
