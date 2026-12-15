<script setup lang="ts">
import { ScadaHostApiService } from '@scada-host/api/scadaApi.ts'
import { useI18n } from '@scada-host/host/i18n.ts'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElCascader, ElMessage } from 'element-plus'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useI18n as useLocalI18n } from 'vue-i18n'
import { text3dMessages } from '@scada-3d/views/scada/text-to-3d/messages.ts'
import type { EquipmentType } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import MonacoTemplateEditor from '../symbol-editor/MonacoTemplateEditor.vue'
import AssetChanges from '../asset-history/AssetChanges.vue'
import AssetReferences from '../asset-history/AssetReferences.vue'
import SymbolDraftEditor from '../symbol-editor/SymbolDraftEditor.vue'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types.ts'
import { symbolRecipePackage } from '../symbol-editor/symbol-sfc-recipe.mjs'
import type { SymbolCategoryChoice, SymbolDraftForm } from './symbol-library-types.ts'

// 全局图元的唯一编辑入口：元数据、绘制（静态/模板/HTML/图表/组件/SVG）和引用历史同在一个对话框。
// 之前「编辑」只改名称、「绘制」另开一个窗口，同一份图元要在两个弹窗之间来回；现在一次保存。
const props = defineProps<{
    modelValue: boolean
    form: SymbolDraftForm
    draft: SymbolDraft | null
    assets: ScadaResource[]
    categoryChoices: SymbolCategoryChoice[]
    disabled?: boolean
    saving?: boolean
    industrial?: boolean
    preset?: EquipmentType
}>()
const emit = defineEmits<{
    'update:modelValue': [value: boolean]
    save: [content: Record<string, unknown>]
    restore: [changeId: string]
}>()

const editor = ref<InstanceType<typeof SymbolDraftEditor>>()
const IndustrialSymbolForm = defineAsyncComponent(() => import('@scada-3d/graphics/industrial-symbols/IndustrialSymbolForm.vue'))
const industrialForm = ref<InstanceType<typeof IndustrialSymbolForm>>()
const industrialDefinition = computed(() => props.assets.find(asset => asset.id === props.form.id)?.content.industrialSymbol)
const { t: local } = useLocalI18n({ useScope: 'local', messages: text3dMessages })
const { t } = useI18n()
const api = useService(ScadaHostApiService)
const categoryPicker = { checkStrictly: true, checkOnClickLeaf: true }
const categoryPath = computed(() => {
    const { category, equipmentType } = props.form
    return equipmentType ? [category.trim(), equipmentType] : [category.trim()]
})

function selectCategory(value: unknown) {
    if (!Array.isArray(value) || typeof value[0] !== 'string') {
        return
    }
    const category = props.categoryChoices.find((choice) => choice.value === value[0])
    if (!category) {
        return
    }
    props.form.category = category.value
    props.form.equipmentType = category.children?.find((choice) => choice.value === value[1])?.value ?? ''
}

const changes = ref<InstanceType<typeof AssetChanges>>()
// 引用与变更历史默认收起：编辑图元时先给几何空间，需要时再展开。
const detail = ref<HTMLDetailsElement>()
const title = computed(() => props.industrial ? local(props.form.id ? 'editSymbol' : 'newSymbol') : (props.form.id ? '编辑全局图元' : '新建全局图元'))
const existing = computed(() => Boolean(props.form.id))

// 换一份图元（新建 / 另一张）时收起历史，避免先看到上一个图元的变更记录。
watch(
    () => props.form.id,
    () => {
        if (detail.value) detail.value.open = false
    }
)

defineExpose({
    reloadChanges: () => changes.value?.reload()
})

/** 图元定义尺寸：即图元盒子本身的大小，也是实时 iframe 的排版宽度。 */
const SIZE = { min: 16, max: 1024 }
/**
 * 输入框里的文本先落在本地 ref，再在 change（失焦/回车）时写回 `draft`：
 * 1) `ElInput` 只给 `:model-value` 不给 v-model 时是「受控」的，每次 input 事件都会把
 *    DOM 值重置回 props —— 表现为「打字打不进去」，所以显示值必须有本地状态；
 * 2) 也不能用 v-model 直连 `draft.width`：每敲一个字符都会让 HTML 图元预览整页重渲染。
 */
const sizeText = ref({ width: '128', height: '128' })
watch(
    () => `${props.draft?.width ?? ''}|${props.draft?.height ?? ''}`,
    () => {
        sizeText.value = {
            width: String(props.draft?.width ?? ''),
            height: String(props.draft?.height ?? '')
        }
    },
    { immediate: true }
)
function setSize(key: 'width' | 'height', raw: string | number | Event) {
    const draft = props.draft
    if (!draft) return
    // `ElInput` 的 change 抛的是值（string | number）；保留原生 Event 分支以防事件直通。
    const text = raw !== null && typeof raw === 'object'
        ? String((raw.target as HTMLInputElement | null)?.value ?? '')
        : String(raw ?? '')
    const value = Number(text)
    if (text.trim() !== '' && Number.isFinite(value)) {
        draft[key] = Math.min(SIZE.max, Math.max(SIZE.min, Math.round(value)))
    }
    // 空值/非法值/超界都回写合法值，避免输入框停在「2000」而实际存的是 1024。
    sizeText.value[key] = String(draft[key])
}

/**
 * 导出最小可用 SFC。
 *
 * 与图元工坊共用同一份 `symbolRecipePackage`：预览、复制与保存走同一条翻译链，
 * 否则"看得懂的导出"就成了两套各说各话的实现。
 *
 * 走当前编辑中的形状（`collect()`）而不是上次保存的版本，因为作者按下按钮时
 * 期待看到的是屏幕上这一份。解析失败（例如模板语法错）原样提示，不导出半成品。
 */
const exported = ref<{ path: string; content: string; dependencies: string[] } | null>(null)

function exportSource() {
    try {
        const content = editor.value?.collect() ?? {}
        const pkg = symbolRecipePackage({
            ...content,
            code: props.form.code,
            name: props.form.name,
            category: props.form.category
        })
        const entry = pkg.files.find((file) => file.path === pkg.entry) ?? pkg.files[0]
        exported.value = { path: entry.path, content: entry.content, dependencies: pkg.dependencies }
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

/** 复制：非安全上下文里 `navigator.clipboard` 不存在，失败要说清楚而不是静默。 */
async function copyExported() {
    if (!exported.value) return
    try {
        await navigator.clipboard.writeText(exported.value.content)
        ElMessage.success('源码已复制')
    } catch {
        ElMessage.error('复制失败：浏览器拒绝了剪贴板写入，请手动选中复制')
    }
}

function save() {
    if (props.disabled || props.saving) return
    let content: Record<string, unknown>
    try {
        const active = props.industrial ? industrialForm.value : editor.value
        if (!active) { throw new Error(local('loadingPreview')) }
        content = active.collect()
    } catch (cause) {
        // 各模式面板只把解析错误画在源码下方，保存时再补一条提示，避免「点了没反应」。
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
        return
    }
    emit('save', content)
}
</script>

<template>
    <ElDialog :model-value="modelValue" :show-close="!saving" :close-on-press-escape="!saving" :title="title"
        width="min(1180px, 96vw)" :close-on-click-modal="!saving" class="symbol-editor-dialog" :align-center="industrial"
        :class="{ 'flex! flex-col max-h-[94dvh] [&>.el-dialog__body]:min-h-0 [&>.el-dialog__body]:overflow-y-auto': industrial }"
        @update:model-value="emit('update:modelValue', $event)">
        <ElForm label-position="top" :disabled="disabled || saving" class="symbol-editor-dialog__meta grid gap-x-[12px] grid-cols-1"
            :class="industrial ? 'md:grid-cols-2' : 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_96px_96px]'">
            <ElFormItem label="标识">
                <!--
                  标识由「名称」派生（中文转拼音 + `custom_` 前缀），新建与编辑都不接受手输：
                  它是画面节点 `node.symbol`、复合图元依赖快照按值引用的键，落库后服务端
                  也会以「资产标识与类型不可修改」拒改。用 `readonly` 而不是 `disabled`：
                  前者仍可聚焦、可选择复制（作者常要把标识粘到脚本里），只是改不了。
                -->
                <ElInput :model-value="form.code" readonly maxlength="80"
                    placeholder="填写名称后自动转拼音生成，保存后不可修改" />
            </ElFormItem>
            <ElFormItem label="名称">
                <ElInput v-model="form.name" maxlength="80" />
            </ElFormItem>
            <ElFormItem v-if="!industrial" :label="t('scada.symbolCategory')">
                <ElCascader :model-value="categoryPath" :options="categoryChoices" :props="categoryPicker"
                    :placeholder="t('scada.symbolCategoryPlaceholder')" class="w-full"
                    @update:model-value="selectCategory" />
            </ElFormItem>
            <!-- 图元定义尺寸就是图元盒子与实时 iframe 的宽度：128×128 的图元放到 1440×900
           画面上必然留一大片边，铺满需要这个尺寸本身够大（16–1024）。 -->
            <ElFormItem v-if="!industrial" label="宽 (px)">
                <ElInput type="number" :min="16" :max="1024" v-model="sizeText.width" aria-label="图元宽度"
                    @change="setSize('width', $event)" />
            </ElFormItem>
            <ElFormItem v-if="!industrial" label="高 (px)">
                <ElInput type="number" :min="16" :max="1024" v-model="sizeText.height" aria-label="图元高度"
                    @change="setSize('height', $event)" />
            </ElFormItem>
        </ElForm>
        <p v-if="!industrial" class="symbol-editor-dialog__size-hint">
            默认 128×128 是图标尺寸；要铺满 1440×900 画面，建议定义 1024×640（同 16:10），
            再在图元属性里点「铺满画布」。
        </p>

        <IndustrialSymbolForm v-if="industrial && modelValue" :key="`${form.id}:${form.revision}`" ref="industrialForm"
            :initial="industrialDefinition" :preset="preset" :disabled="disabled || saving">
            <template #default="{ source, update }">
                <MonacoTemplateEditor :model-value="source" language="html" :height="302" :readonly="disabled || saving" @update:model-value="update" />
            </template>
        </IndustrialSymbolForm>
        <SymbolDraftEditor v-else-if="!industrial && draft" ref="editor" :draft="draft" :disabled="disabled || saving" />

        <details v-if="existing" ref="detail" class="symbol-editor-dialog__detail">
            <summary>引用与变更历史</summary>
            <div class="symbol-editor-dialog__detail-body">
                <AssetReferences :assets="assets" :asset-id="form.id" :disabled="true" />
                <AssetChanges ref="changes" :asset-id="form.id" :load-changes="(params) => api.getGlobalSymbolChanges(params)"
                    :current-revision="form.revision" :disabled="disabled || saving"
                    @restore="emit('restore', $event)" />
            </div>
        </details>

        <template #footer>
            <ElButton v-if="!industrial" :disabled="saving" @click="exportSource">导出源码</ElButton>
            <ElButton :disabled="saving" @click="emit('update:modelValue', false)">取消</ElButton>
            <ElButton type="primary" :loading="saving" :disabled="disabled || (industrial && !industrialForm?.ready)" @click="save">{{ industrial ? local('publish') : '保存' }}</ElButton>
        </template>
    </ElDialog>

    <!-- 导出预览：用真实对话框而不是 HTML 字符串，源码按文本渲染，不需要手工转义。 -->
    <ElDialog :model-value="Boolean(exported)" title="最小可用源码" width="min(880px, 94vw)" class="symbol-export-dialog"
        @update:model-value="exported = null">
        <template v-if="exported">
            <pre class="symbol-export-dialog__code"><code>{{ exported.content }}</code></pre>
            <p class="symbol-export-dialog__hint">
                存成 <code>{{ exported.path }}</code> 即可在普通 Vue 工程里 import；
                参数是 props，调色板语义键是 <code>--sym-*</code> CSS 变量。
                依赖：<code>{{ exported.dependencies.join(', ') }}</code>。
            </p>
        </template>
        <template #footer>
            <ElButton @click="exported = null">关闭</ElButton>
            <ElButton type="primary" @click="copyExported">复制</ElButton>
        </template>
    </ElDialog>
</template>

<style scoped>
.symbol-editor-dialog__size-hint {
    margin: -6px 0 10px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.symbol-editor-dialog__detail {
    margin-top: 10px;
    border-top: 1px solid var(--el-border-color);
    padding-top: 8px;
}

.symbol-editor-dialog__detail>summary {
    cursor: pointer;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    list-style: none;
}

.symbol-editor-dialog__detail>summary::-webkit-details-marker {
    display: none;
}

.symbol-editor-dialog__detail>summary::before {
    content: '▸';
    margin-right: 4px;
    font-size: 9px;
}

.symbol-editor-dialog__detail[open]>summary::before {
    content: '▾';
}

.symbol-editor-dialog__detail-body {
    margin-top: 8px;
}

</style>

<style scoped>
.symbol-export-dialog__code {
    margin: 0;
    max-height: 52vh;
    padding: 10px;
    overflow: auto;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
    font: 12px/1.6 monospace;
    white-space: pre;
    tab-size: 2;
}

.symbol-export-dialog__hint {
    margin: 8px 0 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.6;
}
</style>

<style>
/* 内容永远不超过视口：超高时只滚对话框主体，标题与保存按钮保持可见。 */
.symbol-editor-dialog .el-dialog__body {
    max-height: calc(100vh - 190px);
    overflow: auto;
}
</style>
