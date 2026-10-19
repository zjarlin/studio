<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { effectiveQueryFields } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 查询栏控件：查询区域是按配置循环渲染出来的，字段顺序、标签、占位与控件类型都来自节点配置；
// 未配置时回落到数据来源的默认字段。查询/重置只上抛给宿主，不自行取数。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const source = computed(() => String(props.config.source ?? 'product'))
// 查询字段同样接受运行期元数据：绑定把值传进来后，筛选条件可以整组替换。
const items = computed(() =>
  effectiveQueryFields(source.value, props.config, props.data?.meta).map((field) => ({
    prop: field.key,
    label: field.label,
    placeholder: field.placeholder || '请输入' + field.label,
    type: field.type,
    options: field.options
  }))
)

const values = reactive<Record<string, string>>({})
watch(items, (list) => {
  for (const field of list) {
    if (values[field.prop] === undefined) values[field.prop] = ''
  }
}, { immediate: true })
watch(() => (props.data?.query as Record<string, unknown>) ?? {}, (injected) => {
  for (const field of items.value) {
    const value = injected?.[field.prop]
    values[field.prop] = value === undefined || value === null ? '' : String(value)
  }
}, { deep: true, immediate: true })

function search() {
  emit('request', {
    kind: 'query',
    params: { source: String(props.config.source ?? ''), query: { ...values } }
  })
}
function reset() {
  for (const field of items.value) values[field.prop] = ''
  emit('request', { kind: 'reset', params: { source: String(props.config.source ?? '') } })
}
</script>

<template>
  <PagePanel
    kind="query-bar"
    :title="String(config.title ?? '查询')"
    :status="String(data?.status ?? 'idle')"
    :error="data?.error ? String(data.error) : ''"
  >
    <div class="query-grid">
      <label v-for="item in items" :key="item.prop" class="query-item">
        <span>{{ item.label }}</span>
        <select
          v-if="item.type === 'select'"
          v-model="values[item.prop]"
          :aria-label="item.label"
          :disabled="editing === true"
        >
          <option value="">全部</option>
          <option v-for="option in item.options" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
        <input
          v-else
          v-model="values[item.prop]"
          type="text"
          :aria-label="item.label"
          :placeholder="item.placeholder"
          :disabled="editing === true"
        />
      </label>
    </div>
    <div class="query-actions">
      <button type="button" :disabled="editing === true" @click="search">查询</button>
      <button type="button" :disabled="editing === true" @click="reset">重置</button>
    </div>
  </PagePanel>
</template>

<style scoped>
.query-grid {
  display: grid;
  gap: 6px;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
}
.query-item {
  color: var(--scada-widget-muted);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.query-item input,
.query-item select {
  background: var(--scada-widget-input);
  border: 1px solid var(--scada-widget-border);
  border-radius: 4px;
  box-sizing: border-box;
  color: var(--scada-widget-text);
  min-width: 0;
  padding: 3px 6px;
  width: 100%;
}
.query-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
  margin-top: 6px;
}
.query-actions button {
  background: var(--scada-widget-button);
  border: 1px solid var(--scada-widget-button-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
  cursor: pointer;
  padding: 3px 12px;
}
</style>
