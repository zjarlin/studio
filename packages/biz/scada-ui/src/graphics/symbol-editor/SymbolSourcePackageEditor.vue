<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import type { SymbolDraft } from './symbol-draft-types'
import type { SymbolSourcePackage } from '../symbol-source-package/index.mjs'
import { validateSourcePackage } from '../../../../../common/canvas-kernel/src/template/source-package.mjs'
import { symbolContentFromHtml } from './symbol-html-model.mjs'

const props = defineProps<{ draft: SymbolDraft; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: SymbolSourcePackage] }>()
const clone = (value: SymbolSourcePackage): SymbolSourcePackage => JSON.parse(JSON.stringify(value))
const starter = (): SymbolSourcePackage => ({
  version: 1,
  entry: 'Main.vue',
  dependencies: ['vue'],
  files: [{ path: 'Main.vue', content: props.draft.vueSource || '<script setup lang="ts">\ndefineProps<{ value: number; label: string }>()\n<\/script>\n<template><div>{{ label }} · {{ value }}</div></template>' }]
})
const sourcePackage = ref<SymbolSourcePackage>(clone(props.draft.sourcePackage ?? starter()))
const activePath = ref(sourcePackage.value.entry)
const previewEntry = ref(sourcePackage.value.entry)
const newPath = ref('')
const error = ref('')
const compiling = ref(false)
const rendered = ref('')
const renderedEntry = ref('')
const previewLabel = ref('示例设备')
const previewValue = ref(42)
let revision = 0
let debounce: ReturnType<typeof setTimeout> | undefined
let compiler: ((source: SymbolSourcePackage, entry: string, inputs?: Record<string, unknown>) => string) | undefined

const activeFile = computed(() => sourcePackage.value.files.find((file) => file.path === activePath.value))
const code = computed({
  get: () => activeFile.value?.content ?? '',
  set: (content: string) => { if (activeFile.value) { activeFile.value.content = content } }
})
const language = computed(() => activePath.value.endsWith('.ts') ? 'typescript' : activePath.value.endsWith('.css') ? 'css' : /\.(js|mjs)$/.test(activePath.value) ? 'javascript' : 'html')
const entries = computed(() => sourcePackage.value.files.filter((file) => file.path.endsWith('.vue')))

async function loadCompiler() {
  if (compiler) {
    return compiler
  }
  // TypeScript 与 Vue 编译器只在打开多文件编辑器时加载，不进入工作台首屏。
  const [module, typescript, runtime] = await Promise.all([
    import('../symbol-source-package/index.mjs'),
    import('typescript'),
    import('vue/dist/vue.runtime.global.prod.js?raw')
  ])
  compiler = (source, entry, inputs) => module.compileSourcePackage(source, {
    typescript: typescript.default ?? typescript,
    vueRuntime: runtime.default,
    previewEntry: entry,
    previewInputs: inputs
  }).html
  return compiler
}

async function preview() {
  const version = ++revision
  const source = clone(sourcePackage.value)
  const entry = previewEntry.value
  compiling.value = true
  error.value = ''
  try {
    const compile = await loadCompiler()
    if (version !== revision) {
      return
    }
    const html = compile(source, entry, { label: previewLabel.value, value: previewValue.value })
    rendered.value = html
    renderedEntry.value = entry
  } catch (cause) {
    if (version === revision) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (version === revision) {
      compiling.value = false
    }
  }
}

function schedule() {
  revision++
  clearTimeout(debounce)
  debounce = setTimeout(() => { void preview() }, 200)
}
watch(() => props.draft, (draft) => {
  sourcePackage.value = clone(draft.sourcePackage ?? starter())
  activePath.value = sourcePackage.value.entry
  previewEntry.value = sourcePackage.value.entry
  rendered.value = ''
  renderedEntry.value = ''
})
watch(sourcePackage, (value) => {
  emit('change', clone(value))
  schedule()
}, { deep: true, immediate: true })
watch([previewEntry, previewLabel, previewValue], schedule)
onBeforeUnmount(() => { clearTimeout(debounce); revision++ })

function addFile() {
  try {
    const path = newPath.value.trim()
    const content = path.endsWith('.vue') ? '<template><div>新组件</div></template>' : path.endsWith('.css') ? '/* 组件样式 */\n' : 'export const label = "新模块"\n'
    const candidate = validateSourcePackage({ ...clone(sourcePackage.value), files: [...sourcePackage.value.files, { path, content }] })
    sourcePackage.value = candidate
    activePath.value = path
    newPath.value = ''
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
function deleteFile() {
  if (activePath.value === sourcePackage.value.entry) {
    error.value = '不能删除当前入口，请先选择另一个入口'
    return
  }
  sourcePackage.value.files = sourcePackage.value.files.filter((file) => file.path !== activePath.value)
  if (previewEntry.value === activePath.value) {
    previewEntry.value = sourcePackage.value.entry
  }
  activePath.value = sourcePackage.value.entry
}
function collect() {
  try {
    if (!compiler) {
      throw new Error('源码包编译器正在加载，请稍后保存')
    }
    // 保存始终编译正式入口；不能把子组件预览或上次成功产物当作当前草稿。
    const source = validateSourcePackage(sourcePackage.value)
    const html = compiler(source, source.entry)
    return symbolContentFromHtml({
      category: props.draft.category, width: props.draft.width, height: props.draft.height,
      source: html, sourcePackage: source, parameters: [],
      ports: props.draft.ports, signals: props.draft.signals
    })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    throw cause
  }
}
defineExpose({ collect })
</script>

<template>
  <section class="source-package" aria-label="多文件组件编辑器">
    <p class="source-package__hint">Vue / TypeScript / JavaScript / CSS。依赖仅限 Vue 与可选 ECharts；预览仍在隔离 iframe 中运行。</p>
    <div class="source-package__toolbar">
      <label>入口文件 <select v-model="sourcePackage.entry" :disabled="disabled" aria-label="入口文件"><option v-for="file in entries" :key="file.path" :value="file.path">{{ file.path }}</option></select></label>
      <label><input v-model="sourcePackage.dependencies" type="checkbox" value="echarts" :disabled="disabled" />声明 ECharts 依赖</label>
      <input v-model="newPath" aria-label="新文件路径" placeholder="components/Child.vue" :disabled="disabled" @keydown.enter.prevent="addFile" />
      <button type="button" :disabled="disabled" @click="addFile">新增文件</button>
      <button type="button" :disabled="disabled" @click="deleteFile">删除当前文件</button>
    </div>
    <div v-if="error" class="source-package__error" role="alert">{{ error }}<span v-if="rendered">；保留上次成功预览：{{ renderedEntry }}</span></div>
    <div class="source-package__split">
      <div class="source-package__files">
        <div class="source-package__tabs" role="tablist" aria-label="源码文件">
          <button v-for="file in sourcePackage.files" :key="file.path" type="button" role="tab" :aria-selected="file.path === activePath" @click="activePath = file.path">{{ file.path }}</button>
        </div>
        <MonacoTemplateEditor :key="activePath" :data-source-file="activePath" v-model="code" :language="language" height="360px" :readonly="disabled" />
        <span class="source-package__hint">{{ activePath }} · {{ code.length }} 字符 · {{ sourcePackage.files.length }} 个文件</span>
      </div>
      <aside class="source-package__side">
        <label>独立预览 <select v-model="previewEntry" aria-label="独立预览"><option v-for="file in entries" :key="file.path" :value="file.path">{{ file.path }}</option></select></label>
        <div class="source-package__toolbar">
          <label>标签 <input v-model="previewLabel" aria-label="预览标签" /></label>
          <label>数值 <input v-model.number="previewValue" type="number" aria-label="预览数值" /></label>
        </div>
        <span aria-live="polite">{{ compiling ? '正在编译' : rendered ? `预览：${renderedEntry}` : '尚无成功预览' }}</span>
        <div class="source-package__preview"><HtmlSymbolStage v-if="rendered" :html="rendered" :width="draft.width" :height="draft.height" /></div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.source-package { display: flex; flex-direction: column; gap: 8px; }
.source-package__toolbar, .source-package__tabs { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.source-package__tabs { overflow-x: auto; flex-wrap: nowrap; }
.source-package__tabs button[aria-selected='true'] { color: var(--el-color-primary); border-color: var(--el-color-primary); }
.source-package__split { display: grid; grid-template-columns: minmax(0, 3fr) minmax(240px, 2fr); gap: 12px; }
.source-package__files, .source-package__side { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.source-package__preview { flex: 1; min-height: 220px; border: 1px solid var(--el-border-color); background: var(--el-fill-color-lighter); }
.source-package__hint { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); }
.source-package__error { padding: 8px; color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
button, input, select { max-width: 100%; border: 1px solid var(--el-border-color); border-radius: 4px; background: var(--el-bg-color); color: var(--el-text-color-primary); padding: 5px 8px; }
input[type='number'] { width: 85px; }
button { cursor: pointer; }
label { font-size: 12px; }
@media (max-width: 900px) { .source-package__split { grid-template-columns: minmax(0, 1fr); } }
</style>
