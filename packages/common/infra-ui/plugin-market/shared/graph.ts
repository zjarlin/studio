import type { PluginCategory } from "./index.ts";

/** 依赖边的类型：必需依赖会参与安装排序，可选依赖只表达协作关系。 */
export type PluginDependencyKind = "required" | "optional";

export type PluginDependencyDiagnosticCode =
  | "empty-id"
  | "duplicate-node"
  | "empty-dependency"
  | "self-dependency"
  | "duplicate-dependency"
  | "conflicting-dependency"
  | "missing-dependency"
  | "filtered-dependency"
  | "cycle";

/** 图谱只消费插件清单的依赖字段；`inject` 是 Cordis 服务注入，不进入插件依赖图。 */
export interface PluginDependencyGraphInput {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly category?: PluginCategory;
  readonly requires?: readonly string[];
  readonly optional?: readonly string[];
}

export interface PluginDependencyGraphNode {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly category?: PluginCategory;
  /** 当前筛选/清单里没有对应插件，但被某个依赖关系引用。 */
  readonly external: boolean;
}

export interface PluginDependencyGraphEdge {
  /** 声明依赖的插件。 */
  readonly from: string;
  /** 被依赖的插件。 */
  readonly to: string;
  readonly kind: PluginDependencyKind;
}

export interface PluginDependencyGraphDiagnostic {
  readonly code: PluginDependencyDiagnosticCode;
  readonly message: string;
  readonly pluginId?: string;
  readonly dependencyId?: string;
  readonly path?: readonly string[];
}

export interface PluginDependencyGraph {
  readonly nodes: readonly PluginDependencyGraphNode[];
  readonly edges: readonly PluginDependencyGraphEdge[];
  readonly diagnostics: readonly PluginDependencyGraphDiagnostic[];
}

export interface PluginDependencyGraphOptions {
  /** 全部已登记插件 ID；用于区分“被筛选隐藏”和“清单里根本没有”。 */
  readonly knownIds?: ReadonlySet<string>;
}

function normalizeId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function kindLabel(kind: PluginDependencyKind): string {
  return kind === "required" ? "必需" : "可选";
}

function cycleKey(path: readonly string[]): string {
  const body = path.slice(0, -1);
  let smallest = 0;
  for (let index = 1; index < body.length; index += 1) {
    if (body[index]! < body[smallest]!) smallest = index;
  }
  return [...body.slice(smallest), ...body.slice(0, smallest)].join("\u0000");
}

/**
 * 把插件清单投影成插件依赖知识图谱。
 *
 * 规则与安装语义保持一致：
 * - 只读取 `requires`（实线/必需）与 `optional`（虚线/可选）；`inject` 不参与；
 * - 同一依赖同时出现在两处按必需处理并留下冲突诊断；
 * - 重复节点、重复依赖、自依赖、循环依赖、缺失/被筛选隐藏的依赖都进 `diagnostics`，
 *   不会静默吞掉；
 * - 缺失依赖生成 `external` 节点，保证筛选后的悬挂边仍然看得见。
 */
export function buildPluginDependencyGraph(
  manifests: readonly PluginDependencyGraphInput[],
  options: PluginDependencyGraphOptions = {},
): PluginDependencyGraph {
  const nodes: PluginDependencyGraphNode[] = [];
  const diagnostics: PluginDependencyGraphDiagnostic[] = [];
  const manifestIds = new Set<string>();
  const nodeIds = new Set<string>();
  const edges: PluginDependencyGraphEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const manifest of manifests) {
    const id = normalizeId(manifest.id);
    if (!id) {
      diagnostics.push({
        code: "empty-id",
        message: "插件清单缺少有效 ID，已跳过。",
      });
      continue;
    }
    if (manifestIds.has(id)) {
      diagnostics.push({
        code: "duplicate-node",
        message: `插件重复出现：${id}`,
        pluginId: id,
      });
      continue;
    }
    manifestIds.add(id);
    nodeIds.add(id);
    nodes.push({
      id,
      name: normalizeId(manifest.name) || id,
      ...(manifest.description === undefined
        ? {}
        : { description: manifest.description }),
      ...(manifest.category === undefined ? {} : { category: manifest.category }),
      external: false,
    });
  }

  function addEdge(from: string, to: string, kind: PluginDependencyKind): void {
    const key = `${from}\u0000${to}\u0000${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, kind });
  }

  function ensureExternalNode(id: string, filtered: boolean): void {
    if (nodeIds.has(id)) return;
    nodeIds.add(id);
    nodes.push({
      id,
      name: id,
      description: filtered
        ? "该插件被当前筛选条件隐藏。"
        : "当前清单中未提供该插件。",
      external: true,
    });
  }

  const processedNodes = new Set<string>();
  for (const manifest of manifests) {
    const from = normalizeId(manifest.id);
    if (!from || !manifestIds.has(from) || processedNodes.has(from)) continue;
    processedNodes.add(from);

    const declared = new Map<string, PluginDependencyKind>();
    const groups: readonly [PluginDependencyKind, readonly string[] | undefined][] = [
      ["required", manifest.requires],
      ["optional", manifest.optional],
    ];

    for (const [kind, dependencies] of groups) {
      for (const rawDependency of dependencies ?? []) {
        const to = normalizeId(rawDependency);
        if (!to) {
          diagnostics.push({
            code: "empty-dependency",
            message: `${from} 声明了空的${kindLabel(kind)}依赖。`,
            pluginId: from,
          });
          continue;
        }
        if (to === from) {
          diagnostics.push({
            code: "self-dependency",
            message: `${from} 不能依赖自身。`,
            pluginId: from,
            dependencyId: to,
          });
          continue;
        }

        const previous = declared.get(to);
        if (previous !== undefined) {
          if (previous !== kind) {
            diagnostics.push({
              code: "conflicting-dependency",
              message: `${from} 同时把 ${to} 声明为必需和可选依赖，按必需依赖处理。`,
              pluginId: from,
              dependencyId: to,
            });
          } else {
            diagnostics.push({
              code: "duplicate-dependency",
              message: `${from} 重复声明了${kindLabel(kind)}依赖：${to}`,
              pluginId: from,
              dependencyId: to,
            });
          }
          continue;
        }
        declared.set(to, kind);
        addEdge(from, to, kind);

        if (manifestIds.has(to)) continue;
        const filtered = options.knownIds?.has(to) === true;
        ensureExternalNode(to, filtered);
        diagnostics.push({
          code: filtered ? "filtered-dependency" : "missing-dependency",
          message: filtered
            ? `${from} 依赖的 ${to} 不在当前筛选视图中。`
            : `${from} 依赖的 ${to} 未在当前清单中提供。`,
          pluginId: from,
          dependencyId: to,
        });
      }
    }
  }

  const adjacency = new Map<string, string[]>();
  for (const node of nodes) adjacency.set(node.id, []);
  for (const edge of edges) adjacency.get(edge.from)?.push(edge.to);

  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const reportedCycles = new Set<string>();

  function visit(id: string): void {
    state.set(id, 1);
    stack.push(id);
    for (const next of adjacency.get(id) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const start = stack.indexOf(next);
        if (start >= 0) {
          const path = [...stack.slice(start), next];
          const key = cycleKey(path);
          if (!reportedCycles.has(key)) {
            reportedCycles.add(key);
            diagnostics.push({
              code: "cycle",
              message: `插件循环依赖：${path.join(" -> ")}`,
              pluginId: next,
              path,
            });
          }
        }
        continue;
      }
      if (nextState === 0) visit(next);
    }
    stack.pop();
    state.set(id, 2);
  }

  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) visit(node.id);
  }

  return { nodes, edges, diagnostics };
}
