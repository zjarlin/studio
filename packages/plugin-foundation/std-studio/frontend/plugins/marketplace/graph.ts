export type MarketDependencyKind = 'required' | 'optional'

export type MarketGraphDiagnosticCode =
  | 'empty-id'
  | 'duplicate-node'
  | 'empty-dependency'
  | 'self-dependency'
  | 'duplicate-dependency'
  | 'conflicting-dependency'
  | 'missing-dependency'
  | 'filtered-dependency'
  | 'cycle'

export interface MarketGraphInput {
  readonly id: string
  readonly name?: string
  readonly version?: string
  readonly description?: string
  readonly requires?: readonly string[]
  readonly optional?: readonly string[]
}

export interface MarketGraphNode {
  readonly id: string
  readonly name: string
  readonly version?: string
  readonly description?: string
  readonly external: boolean
}

export interface MarketGraphEdge {
  readonly from: string
  readonly to: string
  readonly kind: MarketDependencyKind
}

export interface MarketGraphDiagnostic {
  readonly code: MarketGraphDiagnosticCode
  readonly message: string
  readonly pluginId?: string
  readonly dependencyId?: string
  readonly path?: readonly string[]
}

export interface MarketGraph {
  readonly nodes: readonly MarketGraphNode[]
  readonly edges: readonly MarketGraphEdge[]
  readonly diagnostics: readonly MarketGraphDiagnostic[]
}

export interface MarketGraphOptions {
  readonly knownIds?: ReadonlySet<string>
}

function normalizeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function kindLabel(kind: MarketDependencyKind): string {
  return kind === 'required' ? '必需' : '可选'
}

function cycleKey(path: readonly string[]): string {
  const body = path.slice(0, -1)
  let smallest = 0
  for (let index = 1; index < body.length; index += 1) {
    if (body[index]! < body[smallest]!) smallest = index
  }
  return [...body.slice(smallest), ...body.slice(0, smallest)].join('\u0000')
}

/** 把市场条目投影成插件依赖图谱：只读取清单里的 requires / optional。 */
export function buildMarketGraph(
  items: readonly MarketGraphInput[],
  options: MarketGraphOptions = {},
): MarketGraph {
  const nodes: MarketGraphNode[] = []
  const diagnostics: MarketGraphDiagnostic[] = []
  const itemIds = new Set<string>()
  const nodeIds = new Set<string>()
  const edges: MarketGraphEdge[] = []
  const edgeKeys = new Set<string>()

  for (const item of items) {
    const id = normalizeId(item.id)
    if (!id) {
      diagnostics.push({ code: 'empty-id', message: '插件缺少有效 ID，已跳过。' })
      continue
    }
    if (itemIds.has(id)) {
      diagnostics.push({ code: 'duplicate-node', message: `插件重复出现：${id}`, pluginId: id })
      continue
    }
    itemIds.add(id)
    nodeIds.add(id)
    nodes.push({
      id,
      name: normalizeId(item.name) || id,
      ...(item.version === undefined ? {} : { version: item.version }),
      ...(item.description === undefined ? {} : { description: item.description }),
      external: false,
    })
  }

  function addEdge(from: string, to: string, kind: MarketDependencyKind): void {
    const key = `${from}\u0000${to}\u0000${kind}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ from, to, kind })
  }

  function ensureExternalNode(id: string, filtered: boolean): void {
    if (nodeIds.has(id)) return
    nodeIds.add(id)
    nodes.push({
      id,
      name: id,
      description: filtered ? '该插件被当前筛选条件隐藏。' : '当前市场中未提供该插件。',
      external: true,
    })
  }

  const processed = new Set<string>()
  for (const item of items) {
    const from = normalizeId(item.id)
    if (!from || !itemIds.has(from) || processed.has(from)) continue
    processed.add(from)

    const declared = new Map<string, MarketDependencyKind>()
    const groups: readonly [MarketDependencyKind, readonly string[] | undefined][] = [
      ['required', item.requires],
      ['optional', item.optional],
    ]
    for (const [kind, dependencies] of groups) {
      for (const rawDependency of dependencies ?? []) {
        const to = normalizeId(rawDependency)
        if (!to) {
          diagnostics.push({
            code: 'empty-dependency',
            message: `${from} 声明了空的${kindLabel(kind)}依赖。`,
            pluginId: from,
          })
          continue
        }
        if (to === from) {
          diagnostics.push({
            code: 'self-dependency',
            message: `${from} 不能依赖自身。`,
            pluginId: from,
            dependencyId: to,
          })
          continue
        }
        const previous = declared.get(to)
        if (previous !== undefined) {
          if (previous !== kind) {
            diagnostics.push({
              code: 'conflicting-dependency',
              message: `${from} 同时把 ${to} 声明为必需和可选依赖，按必需依赖处理。`,
              pluginId: from,
              dependencyId: to,
            })
          } else {
            diagnostics.push({
              code: 'duplicate-dependency',
              message: `${from} 重复声明了${kindLabel(kind)}依赖：${to}`,
              pluginId: from,
              dependencyId: to,
            })
          }
          continue
        }
        declared.set(to, kind)
        addEdge(from, to, kind)

        if (itemIds.has(to)) continue
        const filtered = options.knownIds?.has(to) === true
        ensureExternalNode(to, filtered)
        diagnostics.push({
          code: filtered ? 'filtered-dependency' : 'missing-dependency',
          message: filtered
            ? `${from} 依赖的 ${to} 不在当前筛选结果中。`
            : `${from} 依赖的 ${to} 未在当前市场中提供。`,
          pluginId: from,
          dependencyId: to,
        })
      }
    }
  }

  const adjacency = new Map<string, string[]>()
  for (const node of nodes) adjacency.set(node.id, [])
  for (const edge of edges) adjacency.get(edge.from)?.push(edge.to)

  const state = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
  const reportedCycles = new Set<string>()
  function visit(id: string): void {
    state.set(id, 1)
    stack.push(id)
    for (const next of adjacency.get(id) ?? []) {
      const nextState = state.get(next) ?? 0
      if (nextState === 1) {
        const start = stack.indexOf(next)
        if (start >= 0) {
          const path = [...stack.slice(start), next]
          const key = cycleKey(path)
          if (!reportedCycles.has(key)) {
            reportedCycles.add(key)
            diagnostics.push({
              code: 'cycle',
              message: `插件循环依赖：${path.join(' -> ')}`,
              pluginId: next,
              path,
            })
          }
        }
        continue
      }
      if (nextState === 0) visit(next)
    }
    stack.pop()
    state.set(id, 2)
  }
  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) visit(node.id)
  }

  return { nodes, edges, diagnostics }
}
