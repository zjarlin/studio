<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { editorWrapMode } from './editor-wrap.mjs'
import './editor-busy.css'

// 只做 Monaco 的挂载与双向同步；语法校验归图元模板模型，不在这里复制规则。
// height 允许数字（px）或 CSS 尺寸串，分屏布局下由外层决定高度。
const props = withDefaults(
  defineProps<{
    modelValue: string
    height?: number | string
    readonly?: boolean
    /** Monaco 语法：HTML 用 html，取值脚本用 javascript。 */
    language?: string
    /**
     * 加载提示里的内容名。同一个对话框里有两个 Monaco（源码与取值脚本），
     * 两边都写「粘贴源码」会让脚本区看着像放错了地方。
     */
    hint?: string
  }>(),
  { height: 300, readonly: false, language: 'html', hint: '源码' }
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const host = ref<HTMLDivElement>()
const fallbackInput = ref<HTMLTextAreaElement>()
const failure = ref('')
/**
 * 编辑器是否已可输入。
 *
 * Monaco 是**按需下载**的独立 chunk（`monaco-setup.ts` 连带编辑器内核、四个 worker
 * 与语言服务，压缩后仍是几兆）：从打开源码页到真的能敲字之间有一个空窗期。
 * 以前这段空窗期表现为「代码区一片白、敲什么都没反应、粘贴直接丢」——
 * 用户以为是坏了，其实只是还没下载完。
 */
const loading = ref(true)
/**
 * 只有真的慢才亮加载态。
 *
 * 模块已进浏览器缓存时动态 import 几十毫秒就回来了；每次都闪一下「加载中」
 * 比什么都不显示更像故障（同一个对话框里第二个 Monaco —— 取值脚本 —— 就会这样）。
 */
const slow = ref(false)
/** 加载期的内容：外部替换与临时输入面上的输入都先进这里，编辑器就绪时以它为准。 */
const pending = ref(props.modelValue)

/** 慢于这个时间才认为「值得提示」；毫秒级就绪时完全不出现加载态。 */
const SLOW_HINT_DELAY = 150

let slowTimer: ReturnType<typeof setTimeout> | undefined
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

/**
 * 焦点是否已经落在用户正在敲字的控件里。
 *
 * 只认真正的输入控件（文本框、下拉、可编辑区域）：Element Plus 的弹窗容器自己带
 * `tabindex="-1"` 并在打开时聚焦，它只是「刚打开」的标志，不是用户在输入。
 */
function isEditableElement(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLTextAreaElement) return true
  if (element instanceof HTMLInputElement) {
    // 复选框 / 按钮之类按一下不会因为聚焦丢失而中断输入。
    return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(element.type)
  }
  if (element instanceof HTMLSelectElement) return true
  return (element as HTMLElement).isContentEditable === true
}

/** 输入法是否正在组词：组词期间不写回 DOM，否则候选串会被打断。 */
const composing = ref(false)

/**
 * 临时输入面是**非受控**的：只在一开始与外部整体替换时灌值，其余时候由它自己持有文本。
 *
 * 为什么不用 `:value` 绑定：Vue 每次更新都会把 `value` 写回 DOM，而中文输入法
 * 组词期间 DOM 里是「已上屏 + 候选串」，这一写会把候选打断（表现为打着打着
 * 汉字没了）。所以只在真正来自外部的替换上写一次，且不碰正在组词的输入框。
 */
function writeFallback(value: string) {
  const element = fallbackInput.value
  if (!element || composing.value) return
  if (element.value !== value) element.value = value
}

/** 加载期在临时输入面上的输入：立刻同步给宿主，避免与草稿分叉。 */
function onFallbackInput(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value
  pending.value = value
  emit('update:modelValue', value)
}

onMounted(async () => {
  slowTimer = setTimeout(async () => {
    slowTimer = undefined
    if (!loading.value) return
    slow.value = true
    await nextTick()
    // 空窗期先亮出来还不够：不把焦点给它，用户的下一次 Ctrl+V 仍然落在对话框背景上，
    // 看起来依然像「粘贴没反应」。判据是「焦点不在任何输入控件里」——
    // 刚打开对话框时焦点在弹窗容器或 body，该抢；用户已经在填名称 / 分类时不能抢。
    if (!fallbackInput.value) return
    // 临时输入面刚挂载：此时才把当前内容灌进去（挂载早于这一句，值是空的）。
    fallbackInput.value.value = pending.value
    if (!isEditableElement(document.activeElement)) fallbackInput.value.focus()
  }, SLOW_HINT_DELAY)
  try {
    const { monaco } = await import('./monaco-setup')
    if (!host.value) return
    // 临时输入面可能已经被改过（最常见：整段源码粘进来），就绪后以 `pending` 建编辑器，
    // 不能拿 props 里那份旧值盖回去。
    const value = pending.value
    // 用户已经在临时输入面上打字时，焦点要跟着内容走；没碰过就别抢 ——
    // 打开已有图元的人常常是先改名、填分类。
    const handoffFocus =
      Boolean(fallbackInput.value) && document.activeElement === fallbackInput.value
    const light = document.documentElement.classList.contains('light')
    currentWrap = editorWrapMode(value)
    editor = monaco.editor.create(host.value, {
      value,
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
    loading.value = false
    if (handoffFocus) {
      // 必须等临时输入面从 DOM 摘掉再聚焦：先聚焦、后卸载，焦点会被浏览器退回 body。
      await nextTick()
      editor.focus()
      // 光标落在末尾：临时输入面里刚粘完，下一句通常接着往下写。
      const position = editor.getModel()?.getPositionAt(value.length)
      if (position) editor.setPosition(position)
    }
    editor.onDidChangeModelContent(() => {
      if (syncing) return
      const next = editor?.getValue() ?? ''
      applyWrap(next)
      emit('update:modelValue', next)
    })
  } catch (error) {
    loading.value = false
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    clearTimeout(slowTimer)
    slowTimer = undefined
  }
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor) {
      // 加载期（含加载失败）没有 Monaco 可写：外部替换照样要进临时输入面，
      // 否则就绪后 setValue 会把用户看到的这一段换掉。
      pending.value = value
      writeFallback(value)
      return
    }
    applyWrap(value)
    if (editor.getValue() === value) return
    // 外部整体替换（例如切页签回来）不算用户输入：期间的 setValue 回调不该再 emit。
    syncing = true
    editor.setValue(value)
    syncing = false
  }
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
    class="monaco-template"
    :style="{ height: typeof height === 'number' ? `${height}px` : height }"
    :aria-busy="loading"
  >
    <div v-if="failure" class="monaco-template__error">编辑器加载失败：{{ failure }}</div>
    <div v-show="!failure" ref="host" class="monaco-template__host" />
    <!--
      Monaco 下载期间代码区不是一个死区：同尺寸的纯文本框兜住输入与粘贴，
      就绪那一刻由编辑器接管（内容来自 pending，不是 props 的旧值）。
      用纯文本而不是骨架屏，是因为「等」的人下一步就是想粘代码。
    -->
    <div v-if="!failure && loading && slow" class="monaco-template__pending">
      <div class="monaco-template__pending-head" role="status">
        <span class="editor-busy__spinner" aria-hidden="true" />
        <span>编辑器加载中…可以先在这里粘贴{{ hint }}</span>
      </div>
      <textarea
        ref="fallbackInput"
        class="monaco-template__pending-input"
        :readonly="readonly"
        spellcheck="false"
        autocomplete="off"
        :aria-label="`${hint}（编辑器加载中）`"
        @input="onFallbackInput"
        @compositionstart="composing = true"
        @compositionend="composing = false"
      />
    </div>
  </div>
</template>

<style scoped>
.monaco-template {
  position: relative;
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
/* 临时输入面：盖住编辑器位置，尺寸与它逐像素一致，接管时不跳版。 */
.monaco-template__pending {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
}
.monaco-template__pending-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.monaco-template__pending-input {
  flex: 1;
  min-height: 0;
  width: 100%;
  margin: 0;
  padding: 8px;
  border: 0;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 18px;
  tab-size: 2;
  white-space: pre;
  overflow: auto;
}
</style>
