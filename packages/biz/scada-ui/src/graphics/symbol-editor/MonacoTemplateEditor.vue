<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

// 只做 Monaco 的挂载与双向同步；语法校验归图元模板模型，不在这里复制规则。
// height 允许数字（px）或 CSS 尺寸串，分屏布局下由外层决定高度。
const props = withDefaults(
  defineProps<{
    modelValue: string
    height?: number | string
    readonly?: boolean
    /** Monaco 语法：HTML 用 html，取值脚本用 javascript。 */
    language?: string
  }>(),
  { height: 300, readonly: false, language: 'html' }
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const host = ref<HTMLDivElement>()
const failure = ref('')
let editor: import('monaco-editor').editor.IStandaloneCodeEditor | undefined
let syncing = false

onMounted(async () => {
  try {
    const { monaco } = await import('./monaco-setup')
    if (!host.value) return
    const light = document.documentElement.classList.contains('light')
    editor = monaco.editor.create(host.value, {
      value: props.modelValue,
      language: props.language,
      theme: light ? 'vs' : 'vs-dark',
      automaticLayout: true,
      readOnly: props.readonly,
      fontSize: 12,
      lineHeight: 18,
      tabSize: 2,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: 'none',
      wordWrap: 'on',
      padding: { top: 8, bottom: 8 },
      scrollbar: { alwaysConsumeMouseWheel: false }
    })
    editor.onDidChangeModelContent(() => {
      if (!syncing) emit('update:modelValue', editor?.getValue() ?? '')
    })
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor || editor.getValue() === value) return
    syncing = true
    editor.setValue(value)
    syncing = false
  }
)

onBeforeUnmount(() => {
  editor?.dispose()
  editor = undefined
})
</script>

<template>
  <div
    class="monaco-template"
    :style="{ height: typeof height === 'number' ? `${height}px` : height }"
  >
    <div v-if="failure" class="monaco-template__error">编辑器加载失败：{{ failure }}</div>
    <div v-show="!failure" ref="host" class="monaco-template__host" />
  </div>
</template>

<style scoped>
.monaco-template {
  min-height: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  overflow: hidden;
}
.monaco-template__host {
  width: 100%;
  height: 100%;
}
.monaco-template__error {
  padding: 8px;
  color: var(--el-color-danger);
  font-size: 12px;
}
</style>
