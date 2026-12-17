<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  useId,
  watch,
  type ComponentPublicInstance,
} from "vue";
import {
  buildPluginDependencyGraph,
  PLUGIN_CATEGORY_LABELS,
  pluginRuntimeStateLabel,
  type PluginDependencyGraphEdge,
  type PluginDependencyGraphNode,
  type PluginMarketRecord,
  type PluginRuntimeState,
} from "../index.ts";
import { pluginActionOf } from "./pluginActions.ts";
import {
  GRAPH_NODE_HEIGHT as NODE_HEIGHT,
  GRAPH_NODE_WIDTH as NODE_WIDTH,
  computeGraphLayout,
  computeRenderedEdges,
  edgeKey,
  type RenderedGraphEdge,
} from "./pluginGraphLayout.ts";

defineOptions({ name: "PluginDependencyGraph" });

const props = withDefaults(
  defineProps<{
    records: readonly PluginMarketRecord[];
    busy?: string | null;
    knownIds?: ReadonlySet<string>;
  }>(),
  {
    busy: null,
    knownIds: () => new Set<string>(),
  },
);

const emit = defineEmits<{
  install: [id: string];
  uninstall: [id: string];
  purchase: [id: string];
  checkLicense: [id: string];
}>();

const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const requiredMarkerId = `plugin-graph-required-${instanceId}`;
const optionalMarkerId = `plugin-graph-optional-${instanceId}`;

const graph = computed(() =>
  buildPluginDependencyGraph(
    props.records.map((record) => record.manifest),
    { knownIds: props.knownIds },
  ),
);

const recordById = computed(
  () =>
    new Map(
      props.records.map((record) => [record.manifest.id, record] as const),
    ),
);

const outgoingEdges = computed(() => {
  const map = new Map<string, PluginDependencyGraphEdge[]>();
  for (const edge of graph.value.edges) {
    const list = map.get(edge.from) ?? [];
    list.push(edge);
    map.set(edge.from, list);
  }
  return map;
});

const incomingEdges = computed(() => {
  const map = new Map<string, PluginDependencyGraphEdge[]>();
  for (const edge of graph.value.edges) {
    const list = map.get(edge.to) ?? [];
    list.push(edge);
    map.set(edge.to, list);
  }
  return map;
});

const selectedId = ref<string | null>(null);

watch(
  () => graph.value.nodes.map((node) => node.id).join("\u0000"),
  () => {
    if (
      selectedId.value &&
      !graph.value.nodes.some((node) => node.id === selectedId.value)
    ) {
      selectedId.value = null;
    }
  },
);

const selectedNode = computed(
  () =>
    graph.value.nodes.find((node) => node.id === selectedId.value) ?? null,
);

const selectedRecord = computed(
  () => recordById.value.get(selectedId.value ?? "") ?? null,
);

const selectedAction = computed(() => {
  const record = selectedRecord.value;
  if (!record) return null;
  if (record.state === "locked" && record.manifest.pricing?.type === "paid") {
    return "paid-locked" as const;
  }
  return pluginActionOf(record, props.busy);
});

const dependencyLinks = computed(
  () => outgoingEdges.value.get(selectedId.value ?? "") ?? [],
);

const dependentLinks = computed(
  () => incomingEdges.value.get(selectedId.value ?? "") ?? [],
);

const highlightedIds = computed(() => {
  const result = new Set<string>();
  if (!selectedId.value) return result;

  const walk = (start: string, direction: "outgoing" | "incoming"): void => {
    const stack = [start];
    const seen = new Set<string>([start]);
    while (stack.length > 0) {
      const current = stack.pop()!;
      const links =
        direction === "outgoing"
          ? outgoingEdges.value.get(current)
          : incomingEdges.value.get(current);
      for (const edge of links ?? []) {
        const next = direction === "outgoing" ? edge.to : edge.from;
        if (seen.has(next)) continue;
        seen.add(next);
        result.add(next);
        stack.push(next);
      }
    }
  };

  walk(selectedId.value, "outgoing");
  walk(selectedId.value, "incoming");
  return result;
});

const activeEdgeKeys = computed(() => {
  const keys = new Set<string>();
  if (!selectedId.value) return keys;
  const related = new Set(highlightedIds.value);
  related.add(selectedId.value);
  for (const edge of graph.value.edges) {
    if (related.has(edge.from) && related.has(edge.to)) {
      keys.add(edgeKey(edge));
    }
  }
  return keys;
});

const layout = computed(() => computeGraphLayout(graph.value));

const renderedEdges = computed<RenderedGraphEdge[]>(() =>
  computeRenderedEdges(
    graph.value,
    layout.value,
    activeEdgeKeys.value,
    selectedId.value !== null,
  ),
);

const nodeElements = new Map<string, HTMLButtonElement>();

function setNodeElement(
  id: string,
  element: Element | ComponentPublicInstance | null,
): void {
  if (element instanceof HTMLButtonElement) {
    nodeElements.set(id, element);
  } else {
    nodeElements.delete(id);
  }
}

function nodeTone(node: PluginDependencyGraphNode): string {
  return recordById.value.get(node.id)?.state ?? "external";
}

const dotClasses: Record<string, string> = {
  available: "bg-primary/45",
  checking: "bg-primary",
  installing: "bg-primary",
  installed: "bg-success",
  locked: "bg-warning",
  error: "bg-danger",
  external: "bg-placeholder",
};

function nodeDotClass(node: PluginDependencyGraphNode): string {
  return dotClasses[nodeTone(node)] ?? "bg-placeholder";
}

function nodeStatusLabel(node: PluginDependencyGraphNode): string {
  const record = recordById.value.get(node.id);
  if (record) return pluginRuntimeStateLabel(record.runtimeState);
  return props.knownIds.has(node.id) ? "筛选外" : "未提供";
}

function nodeLabel(id: string): string {
  return graph.value.nodes.find((node) => node.id === id)?.name ?? id;
}

function nodeAriaLabel(node: PluginDependencyGraphNode): string {
  const count = (outgoingEdges.value.get(node.id) ?? []).length;
  return `${node.name}，${nodeStatusLabel(node)}，${count} 个依赖`;
}

function nodeClass(node: PluginDependencyGraphNode): string[] {
  const classes = ["is-node"];
  if (node.id === selectedId.value) {
    classes.push("is-selected");
  } else if (highlightedIds.value.has(node.id)) {
    classes.push("is-related");
  } else if (selectedId.value) {
    classes.push("is-dimmed");
  }
  if (node.external) classes.push("is-external");
  return classes;
}

function selectNode(id: string): void {
  selectedId.value = id;
}

function focusNode(id: string): void {
  void nextTick(() => {
    nodeElements.get(id)?.focus();
  });
}

function moveToRelation(id: string, direction: "outgoing" | "incoming"): void {
  const links =
    direction === "outgoing"
      ? outgoingEdges.value.get(id)
      : incomingEdges.value.get(id);
  const first = links?.[0];
  if (!first) return;
  const next = direction === "outgoing" ? first.to : first.from;
  selectedId.value = next;
  focusNode(next);
}

const runtimeStateClasses: Record<PluginRuntimeState, string> = {
  "not-loaded": "border-line text-muted",
  pending: "border-warning text-warning",
  loading: "border-primary text-primary",
  active: "border-success text-success",
  failed: "border-danger text-danger",
  unloading: "border-primary text-primary",
  disposed: "border-line text-placeholder",
};

const graphAriaLabel = computed(
  () =>
    `插件依赖知识图谱，共 ${graph.value.nodes.length} 个插件，${graph.value.edges.length} 条依赖关系。箭头指向被依赖的插件。`,
);

const legendRequiredLabel = "必需依赖：实线箭头，安装时自动安装";
const legendOptionalLabel = "可选依赖：虚线箭头，不自动安装也不阻止卸载";
</script>

<template>
  <section class="plugin-dependency-graph" aria-label="插件依赖知识图谱">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted" aria-label="依赖图例">
        <span class="inline-flex items-center gap-1.5" :aria-label="legendRequiredLabel" :title="legendRequiredLabel">
          <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
            <line x1="1" y1="5" x2="21" y2="5" class="graph-legend-required" />
            <path d="M21 1.5 L27 5 L21 8.5 Z" class="graph-legend-required-fill" />
          </svg>
          必需依赖
        </span>
        <span class="inline-flex items-center gap-1.5" :aria-label="legendOptionalLabel" :title="legendOptionalLabel">
          <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
            <line x1="1" y1="5" x2="21" y2="5" class="graph-legend-optional" />
            <path d="M21 1.5 L27 5 L21 8.5 Z" class="graph-legend-optional-fill" />
          </svg>
          可选依赖
        </span>
      </div>
      <span class="text-[12px] text-muted">
        {{ graph.nodes.length }} 个插件 · {{ graph.edges.length }} 条依赖 · 箭头指向被依赖方
      </span>
    </div>

    <div class="grid grid-cols-[minmax(0,1fr)_260px] gap-4 max-md:grid-cols-1">
      <div class="min-h-[460px] overflow-auto rounded-lg border border-solid border-line bg-fill p-1">
        <div
          class="relative"
          :style="{ width: `${layout.width}px`, height: `${layout.height}px` }"
          role="group"
          :aria-label="graphAriaLabel"
        >
          <svg
            class="pointer-events-none absolute inset-0"
            :width="layout.width"
            :height="layout.height"
            :viewBox="`0 0 ${layout.width} ${layout.height}`"
            aria-hidden="true"
          >
            <defs>
              <marker
                :id="requiredMarkerId"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 Z" class="graph-marker-required" />
              </marker>
              <marker
                :id="optionalMarkerId"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 Z" class="graph-marker-optional" />
              </marker>
            </defs>
            <path
              v-for="edge in renderedEdges"
              :key="edge.key"
              :d="edge.path"
              :data-kind="edge.kind"
              :data-from="edge.from"
              :data-to="edge.to"
              class="graph-edge"
              :class="[
                edge.kind === 'required' ? 'is-required' : 'is-optional',
                edge.active ? 'is-active' : '',
                edge.dimmed ? 'is-dimmed' : ''
              ]"
              :marker-end="`url(#${edge.kind === 'required' ? requiredMarkerId : optionalMarkerId})`"
            />
          </svg>

          <button
            v-for="node in graph.nodes"
            :key="node.id"
            :ref="(element) => setNodeElement(node.id, element)"
            type="button"
            class="absolute box-border flex flex-col justify-center rounded-lg border border-solid px-3 text-left text-inherit transition-[opacity,box-shadow,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            :class="nodeClass(node)"
            :data-plugin-id="node.id"
            :data-external="node.external ? 'true' : 'false'"
            :style="{
              left: `${layout.positions.get(node.id)?.x ?? 0}px`,
              top: `${layout.positions.get(node.id)?.y ?? 0}px`,
              width: `${NODE_WIDTH}px`,
              height: `${NODE_HEIGHT}px`,
            }"
            :aria-pressed="selectedId === node.id"
            :aria-label="nodeAriaLabel(node)"
            :title="nodeAriaLabel(node)"
            @click="selectNode(node.id)"
            @keydown.left.prevent="moveToRelation(node.id, 'outgoing')"
            @keydown.right.prevent="moveToRelation(node.id, 'incoming')"
          >
            <span class="flex min-w-0 items-center gap-2">
              <span
                class="h-2 w-2 shrink-0 rounded-full"
                :class="nodeDotClass(node)"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ node.name }}</span>
              <span
                v-if="node.external"
                class="shrink-0 rounded bg-fill px-1 text-[10px] text-muted"
              >
                {{ props.knownIds.has(node.id) ? "筛选外" : "未提供" }}
              </span>
            </span>
            <span class="mt-1 block truncate text-[11px] text-muted">{{ node.id }}</span>
          </button>
        </div>
      </div>

      <aside class="min-h-0 rounded-lg border border-solid border-line bg-fill p-3" aria-live="polite">
        <template v-if="selectedNode">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h3 class="m-0 text-[15px]">{{ selectedNode.name }}</h3>
              <p class="m-0 mt-0.5 truncate text-[11px] text-muted">{{ selectedNode.id }}</p>
            </div>
            <span
              v-if="selectedNode.external"
              class="shrink-0 whitespace-nowrap rounded border border-dashed border-line px-1.5 py-0.5 text-[11px] text-muted"
            >
              外部依赖
            </span>
            <span
              v-else-if="selectedRecord"
              class="shrink-0 whitespace-nowrap rounded border border-solid px-1.5 py-0.5 text-[11px]"
              :class="runtimeStateClasses[selectedRecord.runtimeState]"
            >
              {{ pluginRuntimeStateLabel(selectedRecord.runtimeState) }}
            </span>
          </div>

          <p v-if="selectedNode.description" class="m-0 mt-2 text-[12px] leading-[1.5] text-muted">
            {{ selectedNode.description }}
          </p>

          <div v-if="selectedRecord" class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-placeholder">
            <span>{{ PLUGIN_CATEGORY_LABELS[selectedRecord.manifest.category ?? "platform"] }}</span>
            <span v-if="selectedRecord.manifest.publisher">{{ selectedRecord.manifest.publisher }}</span>
            <span v-if="selectedRecord.manifest.version">v{{ selectedRecord.manifest.version }}</span>
          </div>

          <p v-if="selectedRecord?.error" class="m-0 mt-2 text-[12px] leading-[1.4] text-danger">
            {{ selectedRecord.error }}
          </p>

          <div v-if="selectedAction" class="mt-3 flex flex-wrap gap-2">
            <template v-if="selectedAction === 'paid-locked'">
              <button
                type="button"
                class="cursor-pointer rounded-md border border-solid border-line bg-primary px-2.5 py-1.5 text-[12px] text-white disabled:cursor-wait disabled:opacity-65"
                :disabled="props.busy === selectedNode.id"
                @click="emit('purchase', selectedNode.id)"
              >
                购买/升级
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-md border border-solid border-line bg-transparent px-2.5 py-1.5 text-[12px] text-muted disabled:cursor-wait disabled:opacity-65"
                :disabled="props.busy === selectedNode.id"
                @click="emit('checkLicense', selectedNode.id)"
              >
                重新检查
              </button>
            </template>
            <button
              v-else-if="selectedAction === 'locked'"
              type="button"
              class="cursor-not-allowed rounded-md border border-dashed border-line bg-transparent px-2.5 py-1.5 text-[12px] text-placeholder"
              disabled
            >
              内置（不可装卸）
            </button>
            <button
              v-else-if="selectedAction === 'busy'"
              type="button"
              class="cursor-wait rounded-md border border-solid border-line bg-primary px-2.5 py-1.5 text-[12px] text-white opacity-65"
              disabled
            >
              {{ selectedRecord?.state === "checking" ? "检查授权" : "处理中" }}
            </button>
            <button
              v-else-if="selectedAction === 'uninstall'"
              type="button"
              class="uninstall-button cursor-pointer rounded-md border border-solid border-danger bg-transparent px-2.5 py-1.5 text-[12px] text-danger hover:bg-danger/14 focus-visible:bg-danger/14"
              @click="emit('uninstall', selectedNode.id)"
            >
              卸载
            </button>
            <button
              v-else
              type="button"
              class="install-button cursor-pointer rounded-md border border-solid border-line bg-primary px-2.5 py-1.5 text-[12px] text-white"
              @click="emit('install', selectedNode.id)"
            >
              {{ selectedRecord?.state === "error" ? "重试" : "安装" }}
            </button>
          </div>

          <div class="mt-4 space-y-3">
            <section>
              <h4 class="m-0 mb-1.5 text-[12px] text-muted">依赖（{{ dependencyLinks.length }}）</h4>
              <ul v-if="dependencyLinks.length" class="m-0 list-none space-y-1 p-0">
                <li v-for="edge in dependencyLinks" :key="edgeKey(edge)">
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent p-1 text-left text-[12px] text-inherit hover:bg-fill focus-visible:bg-fill"
                    @click="selectNode(edge.to)"
                  >
                    <span
                      class="shrink-0 rounded px-1 text-[10px]"
                      :class="edge.kind === 'required' ? 'bg-primary/15 text-primary' : 'border border-dashed border-line text-muted'"
                    >
                      {{ edge.kind === "required" ? "必需" : "可选" }}
                    </span>
                    <span class="min-w-0 truncate">{{ nodeLabel(edge.to) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else class="m-0 text-[12px] text-placeholder">没有声明依赖</p>
            </section>

            <section>
              <h4 class="m-0 mb-1.5 text-[12px] text-muted">被依赖（{{ dependentLinks.length }}）</h4>
              <ul v-if="dependentLinks.length" class="m-0 list-none space-y-1 p-0">
                <li v-for="edge in dependentLinks" :key="edgeKey(edge)">
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent p-1 text-left text-[12px] text-inherit hover:bg-fill focus-visible:bg-fill"
                    @click="selectNode(edge.from)"
                  >
                    <span
                      class="shrink-0 rounded px-1 text-[10px]"
                      :class="edge.kind === 'required' ? 'bg-primary/15 text-primary' : 'border border-dashed border-line text-muted'"
                    >
                      {{ edge.kind === "required" ? "必需" : "可选" }}
                    </span>
                    <span class="min-w-0 truncate">{{ nodeLabel(edge.from) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else class="m-0 text-[12px] text-placeholder">没有其它插件依赖它</p>
            </section>
          </div>
        </template>
        <p v-else class="m-0 text-[12px] leading-[1.6] text-muted">
          选择图中的插件节点，查看它的必需/可选依赖、被依赖关系与操作。
          也可以用左右方向键沿依赖切换节点。
        </p>
      </aside>
    </div>

    <div
      v-if="graph.diagnostics.length"
      class="mt-3 rounded-md border border-solid border-warning/40 bg-warning/8 p-3 text-[12px]"
      role="status"
    >
      <strong class="mb-1 block text-warning">依赖诊断（{{ graph.diagnostics.length }}）</strong>
      <ul class="m-0 list-disc space-y-1 pl-4 text-muted">
        <li v-for="(diagnostic, index) in graph.diagnostics" :key="`${diagnostic.code}-${index}`">
          {{ diagnostic.message }}
        </li>
      </ul>
    </div>

    <ul class="sr-only" aria-label="插件依赖关系列表">
      <li v-for="edge in graph.edges" :key="`sr-${edgeKey(edge)}`">
        {{ nodeLabel(edge.from) }} {{ edge.kind === "required" ? "必需依赖" : "可选依赖" }}
        {{ nodeLabel(edge.to) }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.is-node {
  background: var(--el-bg-color-overlay, #fff);
  border-color: var(--el-border-color-light, #e4e7ed);
  box-shadow: 0 1px 2px rgb(0 0 0 / 8%);
}

.is-node:hover {
  border-color: var(--el-color-primary-light-5, #a0cfff);
}

.is-node.is-related {
  border-color: var(--el-color-primary-light-5, #a0cfff);
}

.is-node.is-selected {
  border-color: var(--el-color-primary, #409eff);
  background: var(--el-color-primary-light-9, #ecf5ff);
  box-shadow: 0 0 0 2px rgb(64 158 255 / 24%);
}

.is-node.is-dimmed {
  opacity: 0.42;
}

.is-node.is-external {
  border-style: dashed;
  background: transparent;
  color: var(--el-text-color-secondary, #606266);
}

.graph-edge {
  fill: none;
  stroke: var(--el-color-primary, #409eff);
  stroke-width: 1.8;
  transition: opacity 0.15s ease;
}

.graph-edge.is-optional {
  stroke: var(--el-text-color-secondary, #909399);
  stroke-dasharray: 6 5;
}

.graph-edge.is-active {
  stroke-width: 2.2;
}

.graph-edge.is-dimmed {
  opacity: 0.18;
}

.graph-marker-required,
.graph-legend-required-fill {
  fill: var(--el-color-primary, #409eff);
}

.graph-marker-optional,
.graph-legend-optional-fill {
  fill: var(--el-text-color-secondary, #909399);
}

.graph-legend-required,
.graph-legend-optional {
  fill: none;
  stroke-width: 1.8;
}

.graph-legend-required {
  stroke: var(--el-color-primary, #409eff);
}

.graph-legend-optional {
  stroke: var(--el-text-color-secondary, #909399);
  stroke-dasharray: 5 3;
}
</style>
