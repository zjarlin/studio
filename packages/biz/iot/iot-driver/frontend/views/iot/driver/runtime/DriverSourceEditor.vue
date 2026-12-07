<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * 运行时驱动的源码编辑器。
 *
 * Monaco 只在抽屉真正需要输入时加载；加载期间用一个同尺寸的 textarea 兜住
 * 输入与粘贴，避免「打开一片空白、敲字没反应」。校验规则不属于这里：
 * 服务端会执行工厂并做结构校验，编辑器只标记服务端返回的行号。
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    readonly?: boolean
    height?: number | string
  }>(),
  { readonly: false, height: 460 }
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const host = ref<HTMLDivElement>()
const fallback = ref<HTMLTextAreaElement>()
const loading = ref(true)
const slow = ref(false)
const failure = ref('')
const pending = ref(props.modelValue)
/** 输入法正在组词时不写回 DOM，否则候选串会被打断。 */
const composing = ref(false)

const SLOW_HINT_DELAY = 150

let slowTimer: ReturnType<typeof setTimeout> | undefined
let editor: import('monaco-editor').editor.IStandaloneCodeEditor | undefined
let monaco: typeof import('./monaco-setup.ts').monaco | undefined
let syncing = false
let decorations: string[] = []

function writeFallback(value: string) {
  const element = fallback.value
  if (element === undefined || composing.value || element.value === value) {
    return
  }
  element.value = value
}

/**
 * 焦点是否已经落在用户正在输入的控件里。
 *
 * Element Plus 的抽屉容器自己带 `tabindex="-1"` 并在打开时聚焦，它只是
 * 「刚打开」的标志，不是用户在输入；这时把焦点交给兜底文本框是对的。
 */
function isEditableElement(element: Element | null): boolean {
  if (element === null) {
    return false
  }
  if (element instanceof HTMLTextAreaElement) {
    return true
  }
  if (element instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(element.type)
  }
  if (element instanceof HTMLSelectElement) {
    return true
  }
  return (element as HTMLElement).isContentEditable === true
}

function onFallbackInput(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value
  pending.value = value
  emit('update:modelValue', value)
}

async function mountEditor() {
  try {
    const setup = await import('./monaco-setup.ts')
    monaco = setup.monaco
    await nextTick()
    if (host.value === undefined) {
      return
    }
    const handoffFocus = fallback.value !== undefined && document.activeElement === fallback.value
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
      wordWrap: 'off',
      padding: { top: 10, bottom: 10 },
      scrollbar: { alwaysConsumeMouseWheel: false }
    })
    loading.value = false
    if (handoffFocus) {
      await nextTick()
      editor.focus()
      const position = editor.getModel()?.getPositionAt(pending.value.length)
      if (position !== undefined) {
        editor.setPosition(position)
      }
    }
    editor.onDidChangeModelContent(() => {
      if (syncing) {
        return
      }
      emit('update:modelValue', editor?.getValue() ?? '')
    })
  } catch (error) {
    loading.value = false
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    clearTimeout(slowTimer)
    slowTimer = undefined
  }
}

/**
 * 在某一行的行尾挂一条服务端诊断。
 *
 * 只标记、不修改文本：诊断消息里可能包含源码片段，放进 Monaco 的悬停比塞进
 * 页面注释更接近编辑器的原生阅读方式。
 */
function markLine(line: number, message: string) {
  if (editor === undefined || monaco === undefined) {
    return
  }
  const model = editor.getModel()
  if (model === null) {
    return
  }
  const safeLine = Math.min(Math.max(1, line), model.getLineCount())
  decorations = editor.deltaDecorations(decorations, [
    {
      range: new monaco.Range(safeLine, 1, safeLine, model.getLineMaxColumn(safeLine)),
      options: {
        isWholeLine: true,
        className: 'driver-source-error-line',
        hoverMessage: { value: message }
      }
    }
  ])
}

function clearMarkers() {
  if (editor !== undefined) {
    decorations = editor.deltaDecorations(decorations, [])
  }
}

defineExpose({ markLine, clearMarkers })

onMounted(async () => {
  slowTimer = setTimeout(async () => {
    slowTimer = undefined
    if (loading.value) {
      slow.value = true
      await nextTick()
      if (fallback.value === undefined) {
        return
      }
      writeFallback(pending.value)
      if (!isEditableElement(document.activeElement)) {
        fallback.value.focus()
      }
    }
  }, SLOW_HINT_DELAY)
  await mountEditor()
})

watch(
  () => props.modelValue,
  (value) => {
    if (editor === undefined) {
      pending.value = value
      writeFallback(value)
      return
    }
    if (editor.getValue() === value) {
      return
    }
    syncing = true
    editor.setValue(value)
    syncing = false
  }
)

watch(
  () => props.readonly,
  (readonly) => editor?.updateOptions({ readOnly: readonly })
)

onBeforeUnmount(() => {
  clearTimeout(slowTimer)
  slowTimer = undefined
  editor?.dispose()
  editor = undefined
})
</script>

<template>
  <div
    class="driver-source-editor"
    :style="{ height: typeof height === 'number' ? `${height}px` : height }"
    :aria-busy="loading"
  >
    <div v-if="failure" class="driver-source-editor__error">编辑器加载失败：{{ failure }}</div>
    <div v-show="!failure" ref="host" class="driver-source-editor__host" />
    <div v-if="!failure && loading && slow" class="driver-source-editor__pending">
      <div class="driver-source-editor__pending-head" role="status">
        <span class="driver-source-editor__spinner" aria-hidden="true" />
        <span>编辑器加载中，可以先在这里粘贴 TypeScript 源码</span>
      </div>
      <textarea
        ref="fallback"
        class="driver-source-editor__pending-input"
        :readonly="readonly"
        spellcheck="false"
        autocomplete="off"
        aria-label="驱动源码（编辑器加载中）"
        @input="onFallbackInput"
        @compositionstart="composing = true"
        @compositionend="composing = false"
      />
    </div>
  </div>
</template>

<style scoped>
.driver-source-editor {
  position: relative;
  min-height: 200px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
}

.driver-source-editor__host {
  width: 100%;
  height: 100%;
}

.driver-source-editor__error {
  padding: 12px;
  color: var(--el-color-danger);
  font-size: 13px;
}

.driver-source-editor__pending {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
}

.driver-source-editor__pending-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.driver-source-editor__spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--el-border-color);
  border-top-color: var(--el-color-primary);
  border-radius: 50%;
  animation: driver-source-editor-spin 0.9s linear infinite;
}

.driver-source-editor__pending-input {
  flex: 1;
  width: 100%;
  padding: 10px;
  border: 0;
  outline: none;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 13px;
  line-height: 20px;
  resize: none;
}

@keyframes driver-source-editor-spin {
  to {
    transform: rotate(360deg);
  }
}

:deep(.driver-source-error-line) {
  background: color-mix(in srgb, var(--el-color-danger) 14%, transparent);
  border-left: 2px solid var(--el-color-danger);
}
</style>
