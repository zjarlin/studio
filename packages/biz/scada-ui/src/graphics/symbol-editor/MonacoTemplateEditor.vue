<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { editorWrapMode } from './editor-wrap.mjs'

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

// 换行策略抽在 editor-wrap.mjs（纯函数、有单测）：一行几十万字符的矢量源码
// 一旦交给 Monaco 词级换行，会把主线程卡住几十秒。
// 只在策略真的变了时才 updateOptions：每次输入都调会让 Monaco 重排整屏。
let currentWrap: 'on' | 'off' = 'on'
function applyWrap(value: string) {
  const next = editorWrapMode(value)
  if (!editor || next === currentWrap) return
  currentWrap = next
  editor.updateOptions({ wordWrap: next })
}

onMounted(async () => {
  try {
    const { monaco } = await import('./monaco-setup')
    if (!host.value) return
    const light = document.documentElement.classList.contains('light')
    currentWrap = editorWrapMode(props.modelValue)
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
      wordWrap: currentWrap,
      padding: { top: 8, bottom: 8 },
      scrollbar: { alwaysConsumeMouseWheel: false }
    })
    editor.onDidChangeModelContent(() => {
      if (syncing) return
      const value = editor?.getValue() ?? ''
      applyWrap(value)
      emit('update:modelValue', value)
    })
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor) return
    applyWrap(value)
    if (editor.getValue() === value) return
    // 外部整体替换（例如切页签回来）不算用户输入：期间的 setValue 回调不该再 emit。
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
