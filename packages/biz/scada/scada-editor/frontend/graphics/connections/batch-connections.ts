import {
    nodeSymbol,
    type DrawingConnection,
    type DrawingNode
} from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'

export type ConnectionPair = Pick<DrawingConnection, 'from' | 'to'>
export type ConnectionPattern = 'fanOut' | 'chain'

export function drawingPorts(node: DrawingNode, catalog: SymbolDefinition[]) {
    const ports = nodeSymbol(node, catalog).ports
    return {
        from: ports.find((port) => port.id === 'out')?.id ?? ports[0]?.id,
        to: ports.find((port) => port.id === 'in')?.id ?? ports[0]?.id
    }
}

function pairKey({ from, to }: ConnectionPair) {
    return JSON.stringify([from.node, from.port, to.node, to.port])
}

export function planConnections(
    ports: ReadonlyMap<string, ReturnType<typeof drawingPorts>>,
    existing: readonly DrawingConnection[],
    source: string,
    targets: readonly string[],
    pattern: ConnectionPattern
) {
    const known = new Set(existing.filter((line) => line.kind !== 'data').map(pairKey))
    const additions: ConnectionPair[] = []
    let duplicates = 0
    const sequence = [...new Set(targets)].filter((id) => id !== source && ports.get(id)?.to)
    if (!ports.get(source)?.from) {
        return { additions, duplicates }
    }
    for (const [index, target] of sequence.entries()) {
        const previous = pattern === 'chain' && index > 0 ? sequence[index - 1] : source
        const from = ports.get(previous)?.from
        const to = ports.get(target)?.to
        if (!from || !to) {
            continue
        }
        const pair = { from: { node: previous, port: from }, to: { node: target, port: to } }
        const key = pairKey(pair)
        if (known.has(key)) {
            duplicates++
            continue
        }
        known.add(key)
        additions.push(pair)
    }
    return { additions, duplicates }
}
