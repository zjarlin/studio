<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DrawingNode } from './scene.mjs'
import { normalizeSymbolConfig } from '../../../../common/canvas-kernel/src/plugin/config.mjs'

const props = defineProps<{ node: DrawingNode; editing: boolean }>()
const emit = defineEmits<{ update: [patch: Partial<DrawingNode>] }>()
const { t } = useI18n({
  useScope: 'local', fallbackLocale: 'zh',
  messages: {
    zh: { title: '组件参数（JSON）', apply: '应用组件参数', hint: '参数保存在当前图元配置中；应用后可撤销。运行态只读。', invalid: '组件参数必须是合法 JSON 对象', object: '组件参数必须是 JSON 对象，不能是数组或空值' },
    en: { title: 'Component props (JSON)', apply: 'Apply component props', hint: 'Props are saved in this node configuration and can be undone. Read-only at runtime.', invalid: 'Component props must be a valid JSON object', object: 'Component props must be a JSON object, not an array or null' }
  }
})
const draft = ref('')
const error = ref('')
// 节点切换与历史回放跟随文档；其它配置键变化不覆盖未应用的参数草稿。
watch([() => props.node.id, () => props.node.symbol, () => JSON.stringify(props.node.config?.componentProps ?? {}), () => props.editing], () => {
  draft.value = JSON.stringify(props.node.config?.componentProps ?? {}, null, 2)
  error.value = ''
}, { immediate: true })

function apply() {
  if (!props.editing) return
  try {
    let value: unknown
    try { value = JSON.parse(draft.value) } catch { throw new Error(t('invalid')) }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('object'))
    const config = normalizeSymbolConfig(props.node.symbol, { ...props.node.config, componentProps: value })
    error.value = ''
    emit('update', { config })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
</script>

<template>
  <section class="source-component-props">
    <label>{{ t('title') }}<textarea v-model="draft" :aria-label="t('title')" :readonly="!editing" rows="7" spellcheck="false" /></label>
    <p>{{ t('hint') }}</p>
    <p v-if="error" class="source-component-props__error" role="alert">{{ error }}</p>
    <button type="button" :disabled="!editing" @click="apply">{{ t('apply') }}</button>
  </section>
</template>

<style scoped>
.source-component-props { display: grid; gap: 6px; }
label { display: grid; gap: 4px; }
textarea { box-sizing: border-box; width: 100%; resize: vertical; font-family: monospace; color: var(--scada-text-strong); background: var(--scada-bg-input); border: 1px solid var(--scada-border); border-radius: 4px; padding: 6px; }
p { margin: 0; font-size: 12px; color: var(--scada-text-dim); }
.source-component-props__error { color: var(--el-color-danger, #f56c6c); }
</style>
