<script setup lang="ts">
import { appConfig } from '@zjarlin/config-center/host'
import { isSourceNpmDependencyName, validateSourcePackage } from '@zjarlin/canvas-kernel/template/source-package'
import { ElAutocomplete, ElButton, ElInput } from 'element-plus'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import type { SymbolSourcePackage } from '../symbol-source-package/index.mjs'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import type { SymbolDraft } from './symbol-draft-types.ts'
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
const previewParameters = ref('{}')
let revision = 0
let debounce: ReturnType<typeof setTimeout> | undefined
let compiler: ((source: SymbolSourcePackage, entry: string, inputs?: Record<string, unknown>) => Promise<{ html: string; saveHtml: string }>) | undefined
let compiledSource = ''
let compiledHtml = ''
const npmName = ref('')
const npmVersion = ref('')
const npmError = ref('')
const npmRequest = shallowRef<AbortController>()
const npmSuggestions = ['element-plus', '@element-plus/icons-vue', '@smallwei/avue', 'dayjs', 'lodash-es', 'axios', 'camelcase']
const npmText = computed(() => appConfig.locale.startsWith('zh') ? {
    group: 'npm 依赖',
    name: 'npm 包名',
    choose: '选择或输入包名',
    version: 'npm 版本',
    latest: '留空使用最新版本',
    add: '添加 npm 依赖',
    loading: '正在查询最新版本…',
    badName: '请输入有效的 npm 包名。Vue 和 ECharts 由工作台提供。',
    missing: 'npm 没有返回最新版本',
    retry: '无法获取最新版本，请重试或填写具体版本'
} : {
    group: 'npm dependencies',
    name: 'npm package name',
    choose: 'Choose or type a package name',
    version: 'npm version',
    latest: 'Leave blank for the latest release',
    add: 'Add npm dependency',
    loading: 'Looking up the latest version…',
    badName: 'Enter a valid npm package name. Vue and ECharts are provided by the workspace.',
    missing: 'npm did not return a release version',
    retry: 'Could not look up the latest version. Retry or enter a specific version'
})

const activeFile = computed(() => sourcePackage.value.files.find((file) => file.path === activePath.value))
const code = computed({
    get: () => activeFile.value?.content ?? '',
    set: (content: string) => { if (activeFile.value) { activeFile.value.content = content } }
})
const language = computed(() => /\.(ts|mts|tsx)$/.test(activePath.value) ? 'typescript' : activePath.value.endsWith('.css') ? 'css' : /\.(js|mjs|jsx)$/.test(activePath.value) ? 'javascript' : 'html')
const entries = computed(() => sourcePackage.value.files.filter((file) => file.path.endsWith('.vue')))

function previewInputs(): Record<string, unknown> {
    let parameters: unknown
    try {
        parameters = JSON.parse(previewParameters.value)
    } catch {
        throw new Error('组件参数必须是合法 JSON 对象，不能包含函数')
    }
    if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
        throw new Error('组件参数必须是 JSON 对象，不能是数组或空值')
    }
    const pending: unknown[] = [parameters]
    while (pending.length) {
        const value = pending.pop()
        if (typeof value === 'number' && !Number.isFinite(value)) {
            throw new Error('组件参数不能包含非有限数字')
        }
        if (!value || typeof value !== 'object') continue
        for (const [key, child] of Object.entries(value)) {
            if (['__proto__', 'prototype', 'constructor'].includes(key)) {
                throw new Error(`组件参数不能包含原型字段：${key}`)
            }
            pending.push(child)
        }
    }
    return { label: previewLabel.value, value: previewValue.value, ...parameters }
}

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
    compiler = async (source, entry, inputs) => {
        const jsx = module.sourcePackageNeedsJsx(source) ? await import('../symbol-source-package/jsx.mjs') : undefined
        const options = {
            typescript: typescript.default ?? typescript,
            vueRuntime: runtime.default,
            previewEntry: entry,
            previewInputs: inputs,
            jsxTransform: jsx?.transformVueJsx
        }
        const html = (await module.compileSourcePackageWithNpm(source, options)).html
        const saveHtml = (await module.compileSourcePackageWithNpm(source, { ...options, previewEntry: source.entry, previewInputs: undefined })).html
        return { html, saveHtml }
    }
    return compiler
}

async function preview() {
    const version = ++revision
    const source = clone(sourcePackage.value)
    const entry = previewEntry.value
    compiling.value = true
    error.value = ''
    try {
        const inputs = previewInputs()
        const compile = await loadCompiler()
        if (version !== revision) {
            return
        }
        const result = await compile(source, entry, inputs)
        if (version !== revision) return
        compiledSource = JSON.stringify(validateSourcePackage(source))
        compiledHtml = result.saveHtml
        rendered.value = result.html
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
    compiling.value = true
    clearTimeout(debounce)
    debounce = setTimeout(() => { void preview() }, 200)
}
watch(() => props.draft, (draft) => {
    cancelNpmLookup()
    npmName.value = ''
    npmVersion.value = ''
    npmError.value = ''
    sourcePackage.value = clone(draft.sourcePackage ?? starter())
    activePath.value = sourcePackage.value.entry
    previewEntry.value = sourcePackage.value.entry
    previewParameters.value = '{}'
    rendered.value = ''
    renderedEntry.value = ''
})
watch(sourcePackage, (value) => {
    emit('change', clone(value))
    schedule()
}, { deep: true, immediate: true })
watch([previewEntry, previewLabel, previewValue, previewParameters], schedule)
watch([npmName, npmVersion], () => { npmError.value = '' })
onBeforeUnmount(() => {
    clearTimeout(debounce)
    revision++
    cancelNpmLookup()
})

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
function suggestDependencies(input: string) {
    const query = input.trim().toLowerCase()
    return npmSuggestions.filter((name) => name.includes(query)).map((value) => ({ value }))
}

function cancelNpmLookup() {
    npmRequest.value?.abort()
    npmRequest.value = undefined
}

async function fetchLatestNpmVersion(name: string, signal: AbortSignal): Promise<string> {
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
        credentials: 'omit',
        signal
    })
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
    }
    const { version } = await response.json()
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error(npmText.value.missing)
    }
    return version
}

async function addDependency() {
    if (props.disabled || npmRequest.value) {
        return
    }
    const name = npmName.value.trim()
    npmError.value = ''
    if (!isSourceNpmDependencyName(name)) {
        npmError.value = npmText.value.badName
        return
    }
    const input = npmVersion.value.trim()
    const lookup = ['', '*', 'latest'].includes(input.toLowerCase())
    const request = lookup ? new AbortController() : undefined
    npmRequest.value = request
    try {
        const version = request
            ? await fetchLatestNpmVersion(name, AbortSignal.any([request.signal, AbortSignal.timeout(10000)]))
            : input
        if (request?.signal.aborted || props.disabled) {
            return
        }
        const npmDependencies = { ...sourcePackage.value.npmDependencies, [name]: version }
        sourcePackage.value = validateSourcePackage({ ...sourcePackage.value, npmDependencies })
        npmName.value = ''
        npmVersion.value = ''
    } catch (cause) {
        if (!request?.signal.aborted) {
            const reason = cause instanceof Error ? cause.message : String(cause)
            npmError.value = lookup ? `${name}：${npmText.value.retry}（${reason}）` : reason
        }
    } finally {
        if (npmRequest.value === request) {
            npmRequest.value = undefined
        }
    }
}
function removeDependency(name: string) {
    const dependencies = { ...sourcePackage.value.npmDependencies }
    delete dependencies[name]
    sourcePackage.value.npmDependencies = dependencies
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
    if (npmRequest.value) {
        throw new Error(npmText.value.loading)
    }
    try {
        if (!compiler) {
            throw new Error('源码包编译器正在加载，请稍后保存')
        }
        // 保存始终编译正式入口；不能把子组件预览或上次成功产物当作当前草稿。
        const source = validateSourcePackage(sourcePackage.value)
        if (compiling.value || compiledSource !== JSON.stringify(source) || !compiledHtml) {
            throw new Error('当前源码尚未成功编译，请等待依赖解析或修正错误后保存；草稿已保留')
        }
        const html = compiledHtml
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
        <p class="source-package__hint">Vue / TypeScript / JavaScript / CSS。Vue/ECharts 使用宿主单例；npm
            依赖编译时下载并锁定。预览在独立 iframe 中运行。</p>
        <div class="source-package__toolbar">
            <label>入口文件 <select v-model="sourcePackage.entry" :disabled="disabled" aria-label="入口文件">
                    <option v-for="file in entries" :key="file.path" :value="file.path">{{ file.path }}</option>
                </select></label>
            <label><input v-model="sourcePackage.dependencies" type="checkbox" value="echarts" :disabled="disabled" />声明
                ECharts 依赖</label>
            <input v-model="newPath" aria-label="新文件路径" placeholder="components/Child.vue" :disabled="disabled"
                @keydown.enter.prevent="addFile" />
            <button type="button" :disabled="disabled" @click="addFile">新增文件</button>
            <button type="button" :disabled="disabled" @click="deleteFile">删除当前文件</button>
        </div>
        <div class="source-package__toolbar" role="group" :aria-label="npmText.group">
            <ElAutocomplete v-model="npmName" :aria-label="npmText.name" :placeholder="npmText.choose"
                :fetch-suggestions="suggestDependencies" :debounce="0" :disabled="disabled || !!npmRequest" />
            <ElInput v-model="npmVersion" :aria-label="npmText.version" :placeholder="npmText.latest"
                :disabled="disabled || !!npmRequest" style="--el-input-width: 12rem"
                @keydown.enter.stop.prevent="addDependency" />
            <ElButton :disabled="disabled || !npmName.trim()" :loading="!!npmRequest" @click="addDependency">
                {{ npmText.add }}
            </ElButton>
            <span v-if="npmRequest" role="status">{{ npmText.loading }}</span>
            <button v-for="(version, name) in sourcePackage.npmDependencies" :key="name" type="button"
                :disabled="disabled" @click="removeDependency(name)">{{ name }}@{{ version }} ×</button>
        </div>
        <div v-if="npmError" class="source-package__error" role="alert">{{ npmError }}</div>
        <div v-if="error" class="source-package__error" role="alert">{{ error }}<span v-if="rendered">；保留上次成功预览：{{
            renderedEntry }}</span></div>
        <div class="source-package__split">
            <div class="source-package__files">
                <div class="source-package__tabs" role="tablist" aria-label="源码文件">
                    <button v-for="file in sourcePackage.files" :key="file.path" type="button" role="tab"
                        :aria-selected="file.path === activePath" @click="activePath = file.path">{{ file.path
                        }}</button>
                </div>
                <MonacoTemplateEditor :key="activePath" :data-source-file="activePath" v-model="code"
                    :language="language" height="360px" hint="源码" :readonly="disabled" />
                <span class="source-package__hint">{{ activePath }} · {{ code.length }} 字符 · {{
                    sourcePackage.files.length }} 个文件</span>
            </div>
            <aside class="source-package__side">
                <label>独立预览 <select v-model="previewEntry" aria-label="独立预览">
                        <option v-for="file in entries" :key="file.path" :value="file.path">{{ file.path }}</option>
                    </select></label>
                <div class="source-package__toolbar">
                    <label>标签 <input v-model="previewLabel" aria-label="预览标签" /></label>
                    <label>数值 <input v-model.number="previewValue" type="number" aria-label="预览数值" /></label>
                </div>
                <label>组件参数（JSON）<textarea v-model="previewParameters" aria-label="组件参数（JSON）" rows="6"
                        :disabled="disabled" spellcheck="false" /></label>
                <p class="source-package__hint">仅用于预览，不写入保存产物。JSON
                    同名字段覆盖上方标签（label）和数值（value）；空对象沿用上方输入。支持嵌套对象，禁止原型字段和函数。</p>
                <span aria-live="polite">{{ compiling ? '正在编译' : error ? '本次预览失败' : rendered ? `预览：${renderedEntry}` :
                    '尚无成功预览' }}</span>
                <div class="source-package__preview">
                    <HtmlSymbolStage v-if="rendered" :html="rendered" :width="draft.width" :height="draft.height" />
                </div>
            </aside>
        </div>
    </section>
</template>

<style scoped>
.source-package {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.source-package__toolbar,
.source-package__tabs {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.source-package__tabs {
    overflow-x: auto;
    flex-wrap: nowrap;
}

.source-package__tabs button[aria-selected='true'] {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary);
}

.source-package__split {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(240px, 2fr);
    gap: 12px;
}

.source-package__files,
.source-package__side {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.source-package__preview {
    flex: 1;
    min-height: 220px;
    border: 1px solid var(--el-border-color);
    background: var(--el-fill-color-lighter);
}

.source-package__preview :deep(.html-symbol-stage__frame) {
    pointer-events: auto;
}

.source-package__hint {
    margin: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.source-package__error {
    padding: 8px;
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
}

button,
input,
select,
textarea {
    max-width: 100%;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    padding: 5px 8px;
}

textarea {
    box-sizing: border-box;
    display: block;
    width: 100%;
    resize: vertical;
    font-family: monospace;
}

input[type='number'] {
    width: 85px;
}

button {
    cursor: pointer;
}

label {
    font-size: 12px;
}

@media (max-width: 900px) {
    .source-package__split {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
