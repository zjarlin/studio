<script setup lang="ts">
import { UiSwitch, UiButton, UiAlert } from '@zjarlin/ui-overlay'
import { computed, ref, useId, watch } from 'vue'
import type { Item } from '../../kernel/loader'
import { buildMarketGraph, type MarketGraphEdge } from './graph'
import {
  GRAPH_NODE_HEIGHT as NODE_HEIGHT,
  GRAPH_NODE_WIDTH as NODE_WIDTH,
  computeGraphLayout,
  computeRenderedEdges,
  edgeKey,
  type RenderedGraphEdge,
} from './marketGraphLayout'

defineOptions({ name: 'MarketGraph' })

const props = withDefaults(
  defineProps<{
    items: readonly Item[]
    allItems: readonly Item[]
    busy?: boolean
    safe?: boolean
    errors?: ReadonlyMap<string, string>
  }>(),
  {
    busy: false,
    safe: false,
    errors: () => new Map<string, string>(),
  },
)

const emit = defineEmits<{
  action: [item: Item, op: string]
  autoUpdate: [item: Item, enabled: boolean]
}>()

const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
const requiredMarkerId = `market-graph-required-${instanceId}`
const optionalMarkerId = `market-graph-optional-${instanceId}`

const allIds = computed(() => new Set(props.allItems.map((item) => item.id)))
const allById = computed(() => new Map(props.allItems.map((item) => [item.id, item] as const)))
const graph = computed(() => buildMarketGraph(props.items, { knownIds: allIds.value }))

const outgoingEdges = computed(() => {
  const map = new Map<string, MarketGraphEdge[]>()
  for (const edge of graph.value.edges) {
    map.set(edge.from, [...(map.get(edge.from) ?? []), edge])
  }
  return map
})

const incomingEdges = computed(() => {
  const map = new Map<string, MarketGraphEdge[]>()
  for (const edge of graph.value.edges) {
    map.set(edge.to, [...(map.get(edge.to) ?? []), edge])
  }
  return map
})

const selectedId = ref<string | null>(null)
watch(
  () => graph.value.nodes.map((node) => node.id).join('\u0000'),
  () => {
    if (selectedId.value && !graph.value.nodes.some((node) => node.id === selectedId.value)) {
      selectedId.value = null
    }
  },
)

const selectedNode = computed(() => graph.value.nodes.find((node) => node.id === selectedId.value) ?? null)
const selectedItem = computed(() => (selectedId.value ? allById.value.get(selectedId.value) ?? null : null))
const dependencyLinks = computed(() => outgoingEdges.value.get(selectedId.value ?? '') ?? [])
const dependentLinks = computed(() => incomingEdges.value.get(selectedId.value ?? '') ?? [])
const requiredDependents = computed(() => {
  const id = selectedId.value
  return id ? props.allItems.filter((item) => item.enabled && item.requires.includes(id)) : []
})

const highlightedIds = computed(() => {
  const result = new Set<string>()
  if (!selectedId.value) return result
  const walk = (start: string, direction: 'outgoing' | 'incoming'): void => {
    const stack = [start]
    const seen = new Set<string>([start])
    while (stack.length > 0) {
      const current = stack.pop()!
      const links = direction === 'outgoing' ? outgoingEdges.value.get(current) : incomingEdges.value.get(current)
      for (const edge of links ?? []) {
        const next = direction === 'outgoing' ? edge.to : edge.from
        if (seen.has(next)) continue
        seen.add(next)
        result.add(next)
        stack.push(next)
      }
    }
  }
  walk(selectedId.value, 'outgoing')
  walk(selectedId.value, 'incoming')
  return result
})

const activeEdgeKeys = computed(() => {
  const keys = new Set<string>()
  if (!selectedId.value) return keys
  const related = new Set(highlightedIds.value)
  related.add(selectedId.value)
  for (const edge of graph.value.edges) {
    if (related.has(edge.from) && related.has(edge.to)) keys.add(edgeKey(edge))
  }
  return keys
})

const layout = computed(() => computeGraphLayout(graph.value))
const renderedEdges = computed<RenderedGraphEdge[]>(() =>
  computeRenderedEdges(graph.value, layout.value, activeEdgeKeys.value, selectedId.value !== null),
)

function errorOf(item: Item): string {
  return props.errors.get(item.id) || item.error || ''
}

function statusOf(item: Item): string {
  if (errorOf(item)) return '异常'
  if (item.active) return '运行中'
  if (item.enabled) return '待激活'
  if (item.installed) return '已停用'
  return '未安装'
}

const dotClasses: Record<string, string> = {
  running: 'bg-[var(--el-color-success)]',
  pending: 'bg-[var(--el-color-primary)]',
  stopped: 'bg-[var(--el-color-info)]',
  installed: 'bg-[var(--el-text-color-placeholder)]',
  available: 'bg-[var(--el-color-primary-light-5)]',
  error: 'bg-[var(--el-color-danger)]',
  external: 'bg-[var(--el-text-color-placeholder)]',
}

function nodeTone(nodeId: string): string {
  const item = allById.value.get(nodeId)
  if (!item) return 'external'
  if (errorOf(item)) return 'error'
  if (item.active) return 'running'
  if (item.enabled) return 'pending'
  if (item.installed) return 'stopped'
  return 'available'
}

function nodeDotClass(nodeId: string): string {
  return dotClasses[nodeTone(nodeId)] ?? dotClasses.external
}

function nodeStatus(nodeId: string): string {
  const item = allById.value.get(nodeId)
  if (item) return statusOf(item)
  return allIds.value.has(nodeId) ? '筛选外' : '未提供'
}

function nodeLabel(id: string): string {
  return allById.value.get(id)?.name ?? graph.value.nodes.find((node) => node.id === id)?.name ?? id
}

function nodeClass(nodeId: string, external: boolean): string[] {
  const classes = ['is-node']
  if (nodeId === selectedId.value) classes.push('is-selected')
  else if (highlightedIds.value.has(nodeId)) classes.push('is-related')
  else if (selectedId.value) classes.push('is-dimmed')
  if (external && !allById.value.has(nodeId)) classes.push('is-external')
  return classes
}

function selectNode(id: string): void {
  selectedId.value = id
}

const graphAriaLabel = computed(
  () =>
    `插件依赖知识图谱，共 ${graph.value.nodes.length} 个插件，${graph.value.edges.length} 条依赖关系。箭头指向被依赖的插件。`,
)
</script>

<template>
  <section class="market-graph" aria-label="插件依赖知识图谱">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--el-text-color-secondary)]">
        <span class="inline-flex items-center gap-1.5" title="必需依赖：实线箭头，安装时自动安装">
          <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
            <line x1="1" y1="5" x2="21" y2="5" class="graph-legend-required" />
            <path d="M21 1.5 L27 5 L21 8.5 Z" class="graph-legend-required-fill" />
          </svg>
          必需依赖
        </span>
        <span class="inline-flex items-center gap-1.5" title="可选依赖：虚线箭头，不自动安装也不阻止卸载">
          <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
            <line x1="1" y1="5" x2="21" y2="5" class="graph-legend-optional" />
            <path d="M21 1.5 L27 5 L21 8.5 Z" class="graph-legend-optional-fill" />
          </svg>
          可选依赖
        </span>
      </div>
      <span class="text-[12px] text-[var(--el-text-color-secondary)]">
        {{ graph.nodes.length }} 个插件 · {{ graph.edges.length }} 条依赖 · 箭头指向被依赖方
      </span>
    </div>

    <div class="grid grid-cols-[minmax(0,1fr)_260px] gap-4 max-md:grid-cols-1">
      <div class="min-h-[460px] overflow-auto rounded-lg border border-solid border-[var(--el-border-color-lighter)] bg-[var(--el-fill-color-lighter)] p-1">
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
              <marker :id="requiredMarkerId" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 Z" class="graph-marker-required" />
              </marker>
              <marker :id="optionalMarkerId" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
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
                edge.dimmed ? 'is-dimmed' : '',
              ]"
              :marker-end="`url(#${edge.kind === 'required' ? requiredMarkerId : optionalMarkerId})`"
            />
          </svg>

          <button
            v-for="node in graph.nodes"
            :key="node.id"
            type="button"
            class="absolute box-border flex flex-col justify-center rounded-lg border border-solid px-3 text-left text-inherit transition-[opacity,box-shadow,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--el-color-primary)]"
            :class="nodeClass(node.id, node.external)"
            :data-plugin-id="node.id"
            :data-external="node.external ? 'true' : 'false'"
            :style="{
              left: `${layout.positions.get(node.id)?.x ?? 0}px`,
              top: `${layout.positions.get(node.id)?.y ?? 0}px`,
              width: `${NODE_WIDTH}px`,
              height: `${NODE_HEIGHT}px`,
            }"
            :aria-pressed="selectedId === node.id"
            :aria-label="`${node.name}，${nodeStatus(node.id)}`"
            :title="`${node.name}，${nodeStatus(node.id)}`"
            @click="selectNode(node.id)"
          >
            <span class="flex min-w-0 items-center gap-2">
              <span class="h-2 w-2 shrink-0 rounded-full" :class="nodeDotClass(node.id)" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ allById.get(node.id)?.name ?? node.name }}</span>
              <span v-if="node.external && !allById.has(node.id)" class="shrink-0 rounded bg-[var(--el-fill-color)] px-1 text-[10px] text-[var(--el-text-color-secondary)]">未提供</span>
            </span>
            <span class="mt-1 block truncate text-[11px] text-[var(--el-text-color-secondary)]">{{ node.id }}</span>
          </button>
        </div>
      </div>

      <aside class="min-h-0 rounded-lg border border-solid border-[var(--el-border-color-lighter)] bg-[var(--el-fill-color-lighter)] p-3" aria-live="polite">
        <template v-if="selectedNode">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h3 class="m-0 text-[15px]">{{ allById.get(selectedNode.id)?.name ?? selectedNode.name }}</h3>
              <p class="m-0 mt-0.5 truncate text-[11px] text-[var(--el-text-color-secondary)]">{{ selectedNode.id }}</p>
            </div>
            <span v-if="selectedItem" class="shrink-0 whitespace-nowrap rounded border border-solid border-[var(--el-border-color-lighter)] px-1.5 py-0.5 text-[11px] text-[var(--el-text-color-secondary)]">
              {{ statusOf(selectedItem) }}
            </span>
          </div>
          <template v-if="selectedItem">
            <p class="m-0 mt-2 text-[12px] leading-[1.5] text-[var(--el-text-color-regular)]">
              {{ selectedItem.description || '暂无描述' }}
            </p>
            <label
              v-if="selectedItem.installed"
              class="mt-2 inline-flex items-center gap-1.5 text-[12px] text-[var(--el-text-color-secondary)]"
              :title="selectedItem.autoUpdate ? '上传新版本后自动切换' : '已固定当前版本'"
            >
              <span>自动更新</span>
              <UiSwitch
                size="small"
                :model-value="selectedItem.autoUpdate"
                :disabled="props.busy || props.safe"
                :aria-label="'自动更新 ' + selectedItem.name"
                @change="(value: boolean | string | number) => selectedItem && emit('autoUpdate', selectedItem, value === true)"
              />
            </label>
            <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--el-text-color-secondary)]">
              <span>v{{ selectedItem.version }}</span>
              <span v-if="selectedItem.active" class="text-[var(--el-color-success)]">运行中</span>
              <span v-else-if="selectedItem.enabled">已启用</span>
              <span v-else-if="selectedItem.installed">已停用</span>
              <span v-else>未安装</span>
            </div>
            <p v-if="errorOf(selectedItem)" class="m-0 mt-2 text-[12px] leading-[1.4] text-[var(--el-color-danger)]">
              {{ errorOf(selectedItem) }}
            </p>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <UiButton
                size="small"
                :type="selectedItem.enabled ? '' : 'primary'"
                :icon="selectedItem.enabled && requiredDependents.length ? 'ep:lock' : undefined"
                :disabled="props.busy || (selectedItem.enabled && requiredDependents.length > 0) || (props.safe && !selectedItem.enabled)"
                @click="emit('action', selectedItem, selectedItem.enabled ? 'disable' : 'install')"
              >
                {{ selectedItem.enabled ? '停用' : selectedItem.installed ? '启用' : '安装' }}
              </UiButton>
              <UiButton
                v-if="selectedItem.installed"
                size="small"
                link
                :icon="'ep:delete'"
                :title="'卸载' + selectedItem.name"
                :aria-label="'卸载' + selectedItem.name"
                :disabled="props.busy"
                @click="emit('action', selectedItem, 'uninstall')"
              />
            </div>
            <UiAlert
              v-if="requiredDependents.length"
              class="mt-3"
              type="warning"
              :closable="false"
              title="如需停用或卸载，请先停用以下依赖方。"
            />
          </template>
          <p v-else class="m-0 mt-2 text-[12px] text-[var(--el-text-color-secondary)]">
            该依赖当前不在市场中，可能已被卸载或被筛选隐藏。
          </p>

          <div class="mt-4 space-y-3">
            <section>
              <h4 class="m-0 mb-1.5 text-[12px] text-[var(--el-text-color-secondary)]">依赖（{{ dependencyLinks.length }}）</h4>
              <ul v-if="dependencyLinks.length" class="m-0 list-none space-y-1 p-0">
                <li v-for="edge in dependencyLinks" :key="edgeKey(edge)">
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent p-1 text-left text-[12px] text-inherit hover:bg-[var(--el-fill-color)] focus-visible:bg-[var(--el-fill-color)]"
                    @click="selectNode(edge.to)"
                  >
                    <span class="shrink-0 rounded px-1 text-[10px]" :class="edge.kind === 'required' ? 'bg-[var(--el-color-primary-light-9)] text-[var(--el-color-primary)]' : 'border border-dashed border-[var(--el-border-color)] text-[var(--el-text-color-secondary)]'">
                      {{ edge.kind === 'required' ? '必需' : '可选' }}
                    </span>
                    <span class="min-w-0 truncate">{{ nodeLabel(edge.to) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else class="m-0 text-[12px] text-[var(--el-text-color-placeholder)]">没有声明依赖</p>
            </section>

            <section>
              <h4 class="m-0 mb-1.5 text-[12px] text-[var(--el-text-color-secondary)]">被依赖（{{ dependentLinks.length }}）</h4>
              <ul v-if="dependentLinks.length" class="m-0 list-none space-y-1 p-0">
                <li v-for="edge in dependentLinks" :key="edgeKey(edge)">
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent p-1 text-left text-[12px] text-inherit hover:bg-[var(--el-fill-color)] focus-visible:bg-[var(--el-fill-color)]"
                    @click="selectNode(edge.from)"
                  >
                    <span class="shrink-0 rounded px-1 text-[10px]" :class="edge.kind === 'required' ? 'bg-[var(--el-color-primary-light-9)] text-[var(--el-color-primary)]' : 'border border-dashed border-[var(--el-border-color)] text-[var(--el-text-color-secondary)]'">
                      {{ edge.kind === 'required' ? '必需' : '可选' }}
                    </span>
                    <span class="min-w-0 truncate">{{ nodeLabel(edge.from) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else class="m-0 text-[12px] text-[var(--el-text-color-placeholder)]">没有其它插件依赖它</p>
            </section>
          </div>
        </template>
        <p v-else class="m-0 text-[12px] leading-[1.6] text-[var(--el-text-color-secondary)]">
          选择图中的插件节点，查看它的必需/可选依赖、被依赖关系与操作。
        </p>
      </aside>
    </div>

    <div v-if="graph.diagnostics.length" class="mt-3 rounded-md border border-solid border-[var(--el-color-warning-light-5)] bg-[var(--el-color-warning-light-9)] p-3 text-[12px]" role="status">
      <strong class="mb-1 block text-[var(--el-color-warning)]">依赖诊断（{{ graph.diagnostics.length }}）</strong>
      <ul class="m-0 list-disc space-y-1 pl-4 text-[var(--el-text-color-regular)]">
        <li v-for="(diagnostic, index) in graph.diagnostics" :key="`${diagnostic.code}-${index}`">
          {{ diagnostic.message }}
        </li>
      </ul>
    </div>

    <ul class="sr-only" aria-label="插件依赖关系列表">
      <li v-for="edge in graph.edges" :key="`sr-${edgeKey(edge)}`">
        {{ nodeLabel(edge.from) }} {{ edge.kind === 'required' ? '必需依赖' : '可选依赖' }} {{ nodeLabel(edge.to) }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.is-node {
  background: var(--el-bg-color);
  border-color: var(--el-border-color-lighter);
  box-shadow: 0 1px 2px rgb(0 0 0 / 8%);
}
.is-node:hover {
  border-color: var(--el-color-primary-light-5);
}
.is-node.is-related,
.is-node.is-selected {
  border-color: var(--el-color-primary);
}
.is-node.is-selected {
  background: var(--el-color-primary-light-9);
  box-shadow: 0 0 0 2px rgb(40 118 239 / 22%);
}
.is-node.is-dimmed {
  opacity: 0.42;
}
.is-node.is-external {
  border-style: dashed;
  background: transparent;
  color: var(--el-text-color-secondary);
}
.graph-edge {
  fill: none;
  stroke: var(--el-color-primary);
  stroke-width: 1.8;
  transition: opacity 0.15s ease;
}
.graph-edge.is-optional {
  stroke: var(--el-text-color-secondary);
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
  fill: var(--el-color-primary);
}
.graph-marker-optional,
.graph-legend-optional-fill {
  fill: var(--el-text-color-secondary);
}
.graph-legend-required,
.graph-legend-optional {
  fill: none;
  stroke-width: 1.8;
}
.graph-legend-required {
  stroke: var(--el-color-primary);
}
.graph-legend-optional {
  stroke: var(--el-text-color-secondary);
  stroke-dasharray: 5 3;
}
</style>
