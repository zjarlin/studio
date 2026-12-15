<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * 规则文案的 TypeScript 回调编辑器。
 *
 * Monaco 按需加载；加载期间用一个可输入、可粘贴的 textarea 兜住，避免
 * 「打开一片空白、敲字没反应」。同步只做文本双向绑定，语法校验归服务端。
 */
const props = withDefaults(defineProps<{
  modelValue: string
  height?: number | string
  readonly?: boolean
}>(), { height: 260, readonly: false })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const host = ref<HTMLDivElement>()
const fallback = ref<HTMLTextAreaElement>()
const loading = ref(true)
const failure = ref('')
const pending = ref(props.modelValue)
const cssHeight = computed(() => typeof props.height === 'number' ? `${props.height}px` : props.height)
let editor: import('monaco-editor').editor.IStandaloneCodeEditor | undefined
let monaco: typeof import('./monaco-setup.ts').monaco | undefined
let syncing = false

function writeFallback(value: string) {
  if (fallback.value !== undefined && fallback.value.value !== value) fallback.value.value = value
}
function onFallbackInput(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value
  pending.value = value
  emit('update:modelValue', value)
}

onMounted(async () => {
  try {
    const setup = await import('./monaco-setup.ts')
    monaco = setup.monaco
    loading.value = false
    await nextTick()
    if (host.value === undefined) return
    const light = document.documentElement.classList.contains('light')
    editor = monaco.editor.create(host.value, {
      value: pending.value,
      language: 'typescript',
      theme: light ? 'vs' : 'vs-dark',
      automaticLayout: true,
      readOnly: props.readonly,
      fontSize: 13,
      lineHeight: 20,
      tabSize: 2,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: 'none',
      padding: { top: 10, bottom: 10 },
      scrollbar: { alwaysConsumeMouseWheel: false },
    })
    editor.onDidChangeModelContent(() => {
      if (!syncing) emit('update:modelValue', editor?.getValue() ?? '')
    })
  } catch (error) {
    loading.value = false
    failure.value = error instanceof Error ? error.message : String(error)
  }
})

watch(
  () => props.modelValue,
  (value) => {
    if (editor === undefined) {
      pending.value = value
      writeFallback(value)
      return
    }
    if (editor.getValue() === value) return
    syncing = true
    editor.setValue(value)
    syncing = false
  },
)

onBeforeUnmount(() => {
  editor?.dispose()
  editor = undefined
})
</script>

<template>
  <div class="message-script-editor w-full border border-solid border-[var(--el-border-color)] rounded-[4px] overflow-hidden">
    <div v-if="!loading && !failure" ref="host" class="message-script-editor__host w-full" :style="{ height: cssHeight }" />
    <textarea
      v-else
      ref="fallback"
      class="message-script-editor__fallback block w-full box-border p-[10px] border-0 bg-field text-strong [font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace] text-[13px] leading-[20px] resize-y"
      :style="{ height: cssHeight }"
      :value="pending"
      :readonly="readonly"
      spellcheck="false"
      @input="onFallbackInput"
    />
    <div v-if="loading" class="rule-muted text-muted text-[12px] leading-[20px]">Monaco 编辑器加载中，可先在文本框里输入…</div>
    <div v-if="failure" class="rule-template-warning text-warning text-[12px] leading-[20px] mt-[4px]">Monaco 加载失败：{{ failure }}（可继续用文本框编辑）</div>
  </div>
</template>
