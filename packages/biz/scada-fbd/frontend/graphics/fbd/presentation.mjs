import { blockType } from '@scada-kernel/graphics/fbd/model.mjs'
import { formatShapeOutput } from '@scada-kernel/graphics/runtime.mjs'

/** 转速单位：图元可用 `config.unit` 覆盖，默认按设备额定转速的通用单位。 */
function speedUnit(node) {
  const unit = node.config?.unit
  return typeof unit === 'string' && unit.trim() ? unit.trim() : 'r/min'
}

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
    // 图元的标签是运行值唯一的显示通道：值、转速按端口声明顺序拼在这里。
    const notes = []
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
        notes.push(formatted.text)
      }
    }
    if (outputs.fillFraction) {
      const packet = outputs.fillFraction
      next.fillFraction =
        packet.status === 'good' ? Math.max(0, Math.min(1, packet.value)) : undefined
    }
    // 转速只投影到图元自身：采不到就是 undefined，不拿额定转速冒充实时值。
    if (outputs.speed) {
      const packet = outputs.speed
      next.speed = packet.status === 'good' ? packet.value : undefined
      if (packet.status === 'good' && 'symbol' in node) {
        notes.push(formatShapeOutput(packet.value, { decimals: 0 }).text + ' ' + speedUnit(node))
      }
    }
    if (outputs.state) {
      const packet = outputs.state
      next.state = packet.status === 'good' ? (packet.value ? 'running' : 'idle') : 'offline'
    }
    if ('symbol' in node && notes.length) {
      next.label = node.label + ' · ' + notes.join(' · ')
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
