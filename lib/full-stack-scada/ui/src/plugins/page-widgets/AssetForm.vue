<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { formDefaults, normalizeFormValues, resolvePageSource, validateFormValues } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 资产表单控件：按数据来源的字段定义渲染新增/编辑表单。
// 校验在控件层先给出即时反馈，提交后仍由宿主与服务端复核。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const source = computed(() => String(props.config.source ?? 'product'))
const descriptor = computed(() => resolvePageSource(source.value))
const form = computed(() => (props.data?.form as Record<string, unknown>) ?? {})
const visible = computed(() => form.value.visible === true)
const mode = computed(() => (form.value.mode === 'edit' ? 'edit' : 'create'))
const errors = computed(() => (Array.isArray(form.value.errors) ? form.value.errors : []) as string[])

const values = reactive<Record<string, unknown>>(formDefaults(source.value))
const localErrors = reactive<string[]>([])

watch(source, (next) => {
  Object.assign(values, formDefaults(next))
}, { immediate: true })

watch(
  () => form.value.values,
  (injected) => {
    Object.assign(values, formDefaults(source.value), normalizeFormValues(source.value, injected ?? {}))
  },
  { deep: true, immediate: true }
)

function submit() {
  if (props.editing === true) return
  const payload = normalizeFormValues(source.value, values)
  localErrors.splice(0, localErrors.length, ...validateFormValues(source.value, values))
  if (localErrors.length) {
    return
  }
  emit('request', {
    kind: 'action',
    params: {
      source: source.value,
      action: 'submit',
      payload: { mode: mode.value, values: payload, id: form.value.id ?? null }
    }
  })
}

function cancel() {
  if (props.editing === true) return
  emit('request', { kind: 'action', params: { source: source.value, action: 'cancel' } })
}
</script>

<template>
  <PagePanel
    kind="asset-form"
    :title="String(config.title ?? '资产表单') + (mode === 'edit' ? ' · 编辑' : ' · 新建')"
    :status="String(data?.status ?? (visible ? 'ready' : 'idle'))"
    :error="data?.error ? String(data.error) : ''"
  >
    <p v-if="!visible" class="form-hint">从列表选择「新增」或「编辑」后在此填写。</p>
    <div v-else class="form-grid">
      <label v-for="field in descriptor.fields" :key="field.key" class="form-item">
        <span>{{ field.label }}<i v-if="field.required">*</i></span>
        <input
          v-model="values[field.key]"
          :type="field.type === 'number' ? 'number' : 'text'"
          :aria-label="field.label"
          :disabled="editing === true"
          :placeholder="'请输入' + field.label"
        />
      </label>
    </div>
    <ul v-if="visible && (localErrors.length || errors.length)" class="form-errors" role="alert">
      <li v-for="item in (localErrors.length ? localErrors : errors)" :key="item">{{ item }}</li>
    </ul>
    <div v-if="visible" class="form-actions">
      <button type="button" class="primary" :disabled="editing === true" @click="submit">保存</button>
      <button type="button" :disabled="editing === true" @click="cancel">取消</button>
    </div>
  </PagePanel>
</template>

<style scoped>
.form-hint {
  color: var(--scada-widget-muted);
  margin: 6px 0 0;
}
.form-grid {
  display: grid;
  gap: 6px;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
}
.form-item {
  color: var(--scada-widget-muted);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.form-item i {
  color: var(--scada-widget-alarm);
  font-style: normal;
  margin-left: 2px;
}
.form-item input {
  background: var(--scada-widget-input);
  border: 1px solid var(--scada-widget-border);
  border-radius: 4px;
  box-sizing: border-box;
  color: var(--scada-widget-text);
  min-width: 0;
  padding: 3px 6px;
  width: 100%;
}
.form-errors {
  color: var(--scada-danger);
  margin: 6px 0 0;
  padding-left: 18px;
}
.form-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
  margin-top: 8px;
}
.form-actions button {
  background: var(--scada-widget-button);
  border: 1px solid var(--scada-widget-button-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
  cursor: pointer;
  padding: 3px 12px;
}
.form-actions button.primary {
  background: var(--scada-widget-active);
  color: var(--scada-widget-accent);
}
</style>
