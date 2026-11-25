<script setup lang="ts">
import type { SymbolPart, SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { ElMessage } from 'element-plus'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import SymbolParts from '../SymbolParts.vue'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import SymbolSourcePackageEditor from './SymbolSourcePackageEditor.vue'
import SymbolTemplateParameters from './SymbolTemplateParameters.vue'
import { SVG_SYMBOL_PROMPT, svgPreview, symbolContentFromSvg } from './svg-symbol-model.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types.ts'
import {
    htmlParameters,
    htmlPreview,
    htmlWarnings,
    symbolContentFromHtml
} from './symbol-html-model.mjs'
import { detectSymbolSource, normalizeSymbolSource } from './symbol-source.mjs'

const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const packageMode = ref(!!props.draft.sourcePackage)
const packageEditor = ref<InstanceType<typeof SymbolSourcePackageEditor>>()
const source = ref('')
const script = ref('')
const format = ref<'html' | 'svg' | 'vue'>('html')
const parameters = ref<Draft['parameters']>([])
const rendered = ref('')
const parts = ref<SymbolPart[]>([])
const previewState = ref<SymbolState>('idle')
const error = ref('')
const warnings = ref<string[]>([])
const isRendering = ref(false)
const count = computed(() => parts.value.length)
let debounce: ReturnType<typeof setTimeout> | undefined
let renderVersion = 0
let vueCompiler: ((source: string) => string) | undefined

const HINT =
    '粘贴整段源码后自动识别 HTML、SVG 或 Vue SFC。Vue 支持 TypeScript / TSX / JSX、任意 npm 包、动态 import 与 echarts；产物自带 Vue 运行时，其余依赖由 CDN 解析。SVG 会转换成可随状态配色的图元部件。HTML 的 {{ value }} / {{ label }} 可读实时值；脚本取值放在下方独立编辑器。配色可使用 var(--sym-accent) 等变量。'

function readParameters() {
    if (format.value !== 'html') return parameters.value
    try {
        return htmlParameters(normalizeSymbolSource(source.value), parameters.value, script.value)
    } catch {
        return parameters.value
    }
}

/**
 * Vue 编译器 + 内联运行时。
 *
 * 产物是**自包含文档**：Vue 的全局构建原文内联进去（102 KB），所以预览、画布运行态
 * 与「单独打开产物」看到的是同一份运行时。`?raw` 由 Vite 提供，懒加载 —— 只在作者
 * 真的写 Vue 图元时才付出这份体积。
 */
async function loadVueCompiler(): Promise<(source: string) => string> {
    const [module, runtime] = await Promise.all([
        import('./vue-symbol-compiler.mjs'),
        import('vue/dist/vue.runtime.global.prod.js?raw')
    ])
    const vueRuntime = typeof runtime.default === 'string' ? runtime.default : ''
    return (source: string) => module.compileVueSymbol(source, { vueRuntime })
}

async function render() {
    if (packageMode.value) {
        return
    }
    const version = ++renderVersion
    const raw = normalizeSymbolSource(source.value)
    format.value = detectSymbolSource(raw)
    warnings.value = []
    error.value = ''
    rendered.value = ''
    parts.value = []
    if (!raw.trim()) {
        isRendering.value = false
        return
    }
    isRendering.value = true
    try {
        if (format.value === 'svg') {
            const result = svgPreview(raw, props.draft.width, props.draft.height)
            if (version !== renderVersion) return
            parts.value = result.parts as SymbolPart[]
            warnings.value = result.warnings
        } else if (format.value === 'vue') {
            const compiler = await loadVueCompiler()
            if (version !== renderVersion) return
            vueCompiler = compiler
            rendered.value = compiler(raw)
        } else {
            rendered.value = htmlPreview(raw, parameters.value, {}, script.value, {
                width: props.draft.width,
                height: props.draft.height
            })
            warnings.value = htmlWarnings(raw)
        }
    } catch (cause) {
        if (version !== renderVersion) return
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (version === renderVersion) isRendering.value = false
    }
}

watch(
    () => props.draft,
    (draft) => {
        packageMode.value = !!draft.sourcePackage
        source.value = draft.vueSource || draft.svg || draft.html || ''
        script.value = draft.script || ''
        format.value = detectSymbolSource(source.value)
        parameters.value = draft.parameters?.map((item) => ({ ...item })) ?? []
        void render()
    },
    { immediate: true }
)

watch([source, script], () => {
    renderVersion++
    format.value = detectSymbolSource(source.value)
    rendered.value = ''
    parts.value = []
    clearTimeout(debounce)
    debounce = setTimeout(() => {
        parameters.value = readParameters()
        void render()
    }, 180)
})
watch(
    parameters,
    () => {
        if (format.value === 'html') void render()
    },
    { deep: true }
)
// 图元定义尺寸变了要重排：SVG 的 viewBox 与 HTML 的排版盒都按它算。
watch([() => props.draft.width, () => props.draft.height], () => {
    if (!packageMode.value) void render()
})
onBeforeUnmount(() => {
    clearTimeout(debounce)
    renderVersion++
})

const placeholder = computed(() => !source.value.trim() && !error.value)
function collect() {
    if (packageMode.value) {
        if (!packageEditor.value) {
            throw new Error('多文件编辑器尚未就绪')
        }
        return packageEditor.value.collect()
    }
    const normalized = normalizeSymbolSource(source.value)
    const currentFormat = detectSymbolSource(normalized)
    if (currentFormat === 'svg')
        return symbolContentFromSvg({
            category: props.draft.category,
            width: props.draft.width,
            height: props.draft.height,
            source: normalized,
            ports: props.draft.ports,
            signals: props.draft.signals
        })
    if (currentFormat === 'vue') {
        if (!vueCompiler) throw new Error('Vue 编译器正在加载，请待预览完成后保存')
        // 首次保存也实际编译一次，避免延迟预览中的错误漏过保存。
        const html = vueCompiler(normalized)
        return symbolContentFromHtml({
            category: props.draft.category,
            width: props.draft.width,
            height: props.draft.height,
            source: html,
            vueSource: normalized,
            parameters: [],
            ports: props.draft.ports,
            signals: props.draft.signals
        })
    }
    return symbolContentFromHtml({
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        source: normalized,
        parameters: readParameters(),
        script: script.value,
        ports: props.draft.ports,
        signals: props.draft.signals
    })
}

function openPackage() {
    if (!props.draft.sourcePackage && detectSymbolSource(source.value) === 'vue') {
        props.draft.sourcePackage = {
            version: 1, entry: 'Main.vue', dependencies: ['vue'],
            files: [{ path: 'Main.vue', content: normalizeSymbolSource(source.value) }]
        }
    }
    packageMode.value = true
}

async function copySvgPrompt() {
    try {
        await navigator.clipboard.writeText(SVG_SYMBOL_PROMPT)
        ElMessage.success('AI 提示词已复制：生成 SVG 后粘贴回来即可')
    } catch {
        ElMessage.warning('浏览器拒绝了剪贴板读写，请手动复制 SVG 提示词')
    }
}
defineExpose({ collect })
</script>

<template>
    <div class="symbol-source">
        <div class="symbol-source__mode" role="group" aria-label="源码编辑模式">
            <ElButton :type="!packageMode ? 'primary' : 'default'" size="small" @click="packageMode = false">单文件 HTML /
                SVG / Vue</ElButton>
            <ElButton :type="packageMode ? 'primary' : 'default'" size="small" @click="openPackage">多文件 Vue 组件
            </ElButton>
        </div>
        <SymbolSourcePackageEditor v-if="packageMode" ref="packageEditor" :draft="draft" :disabled="disabled"
            @change="draft.sourcePackage = $event" />
        <template v-else>
            <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
            <ElAlert v-for="warning in warnings" :key="warning" :title="warning" type="warning" :closable="false"
                show-icon />
            <div class="symbol-source__split">
                <section class="symbol-source__code">
                    <header class="symbol-source__head">
                        <span>源码（自动识别）</span>
                        <span class="symbol-source__meta">
                            {{ source.length }} 字符 · {{ format.toUpperCase() }}
                            <template v-if="format === 'svg'"> · {{ count }} 部件</template>
                            <template v-else-if="format === 'html'"> · {{ parameters.length }} 参数</template>
                        </span>
                        <ElButton v-if="format === 'svg'" link type="primary" size="small" :disabled="disabled"
                            @click="copySvgPrompt">
                            复制 SVG 提示词
                        </ElButton>
                    </header>
                    <MonacoTemplateEditor v-model="source" height="100%" :readonly="disabled"
                        class="symbol-source__monaco" />
                </section>
                <aside class="symbol-source__side">
                    <header class="symbol-source__head">
                        <span>预览 · {{ format.toUpperCase() }}</span>
                        <ElSelect v-if="format === 'svg' || format === 'vue'" v-model="previewState" size="small"
                            :disabled="disabled">
                            <ElOption label="静止" value="idle" />
                            <ElOption label="运行" value="running" />
                            <ElOption label="告警" value="alarm" />
                            <ElOption label="离线" value="offline" />
                        </ElSelect>
                    </header>
                    <div class="symbol-source__preview">
                        <SymbolParts v-if="format === 'svg' && parts.length" :parts="parts" :state="previewState"
                            :width="draft.width" :height="draft.height" />
                        <HtmlSymbolStage v-else-if="rendered" :html="rendered" :width="draft.width"
                            :height="draft.height" :state="previewState" />
                        <p v-else-if="placeholder" class="symbol-source__empty">
                            把 HTML、SVG 或 Vue 源码粘贴到左侧
                        </p>
                        <p v-else-if="isRendering" class="symbol-source__empty">正在编译并预览…</p>
                    </div>
                    <section v-if="format === 'html'" class="symbol-source__params">
                        <header class="symbol-source__head">
                            <span>参数</span><span class="symbol-source__meta">{{ parameters.length }} 个</span>
                        </header>
                        <SymbolTemplateParameters :parameters="parameters" :disabled="disabled"
                            @change="parameters = $event" />
                    </section>
                    <section v-if="format === 'html'" class="symbol-source__script">
                        <header class="symbol-source__head">取值脚本（可选）</header>
                        <MonacoTemplateEditor v-model="script" height="150px" language="javascript"
                            :readonly="disabled" />
                    </section>
                </aside>
            </div>
            <footer class="symbol-source__footer">{{ HINT }}</footer>
        </template>
    </div>
</template>

<style scoped>
.symbol-source {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.symbol-source__split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(320px, 40%);
    gap: 12px;
    height: clamp(300px, 46vh, 520px);
}

.symbol-source__code,
.symbol-source__side {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.symbol-source__monaco {
    flex: 1;
    min-height: 0;
}

.symbol-source__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex: none;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
}

.symbol-source__meta {
    color: var(--el-text-color-secondary);
    font-size: 11px;
    font-weight: 400;
}

.symbol-source__preview {
    display: grid;
    place-items: center;
    flex: 1;
    min-height: 100px;
    overflow: hidden;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-fill-color-lighter);
}

.symbol-source__preview :deep(svg) {
    max-width: 100%;
    max-height: 100%;
}

.symbol-source__empty {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.symbol-source__params {
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-height: 35%;
    overflow: auto;
}

.symbol-source__script {
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.symbol-source__footer {
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 1.6;
}

@media (max-width: 900px) {
    .symbol-source__split {
        grid-template-columns: minmax(0, 1fr);
        height: auto;
    }

    .symbol-source__code {
        height: 260px;
    }

    .symbol-source__side {
        min-height: 300px;
    }
}

.symbol-source__head :deep(.el-select) {
    width: 108px;
    flex: none;
}
</style>
