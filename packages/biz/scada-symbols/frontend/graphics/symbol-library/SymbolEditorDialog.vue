<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import AssetChanges from '../asset-history/AssetChanges.vue'
import { getGlobalSymbolChanges } from '@scada-host/api/scadaApi.ts'
import AssetReferences from '../asset-history/AssetReferences.vue'
import SymbolDraftEditor from '../symbol-editor/SymbolDraftEditor.vue'
import type { SymbolDraft } from '../symbol-editor/symbol-draft-types'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import type { SymbolDraftForm } from './symbol-library-types'

// 全局图元的唯一编辑入口：元数据、绘制（静态/模板/HTML/图表/组件/SVG）和引用历史同在一个对话框。
// 之前「编辑」只改名称、「绘制」另开一个窗口，同一份图元要在两个弹窗之间来回；现在一次保存。
const props = defineProps<{
  modelValue: boolean
  form: SymbolDraftForm
  draft: SymbolDraft | null
  assets: ScadaResource[]
  disabled?: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [content: Record<string, unknown>]
  restore: [changeId: string]
}>()

const editor = ref<InstanceType<typeof SymbolDraftEditor>>()
const changes = ref<InstanceType<typeof AssetChanges>>()
// 引用与变更历史默认收起：编辑图元时先给几何空间，需要时再展开。
const detail = ref<HTMLDetailsElement>()
const title = computed(() => (props.form.id ? '编辑全局图元' : '新建全局图元'))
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

function save() {
  if (props.disabled || props.saving) return
  let content: Record<string, unknown>
  try {
    content = editor.value?.collect() ?? {}
  } catch (cause) {
    // 各模式面板只把解析错误画在源码下方，保存时再补一条提示，避免「点了没反应」。
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    return
  }
  emit('save', content)
}
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    :title="title"
    width="min(1180px, 96vw)"
    :close-on-click-modal="!saving"
    class="symbol-editor-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <ElForm label-position="top" :disabled="disabled || saving" class="symbol-editor-dialog__meta">
      <ElFormItem label="标识">
        <!-- 标识由共享图库自动分配并保持唯一，新建与编辑都不接受手输。 -->
        <ElInput v-model="form.code" disabled maxlength="80" />
      </ElFormItem>
      <ElFormItem label="名称"><ElInput v-model="form.name" maxlength="80" /></ElFormItem>
      <ElFormItem label="分类"><ElInput v-model="form.category" maxlength="40" /></ElFormItem>
      <!-- 图元定义尺寸就是图元盒子与实时 iframe 的宽度：128×128 的图元放到 1440×900
           画面上必然留一大片边，铺满需要这个尺寸本身够大（16–1024）。 -->
      <ElFormItem label="宽 (px)">
        <ElInput
          type="number"
          :min="16"
          :max="1024"
          v-model="sizeText.width"
          aria-label="图元宽度"
          @change="setSize('width', $event)"
        />
      </ElFormItem>
      <ElFormItem label="高 (px)">
        <ElInput
          type="number"
          :min="16"
          :max="1024"
          v-model="sizeText.height"
          aria-label="图元高度"
          @change="setSize('height', $event)"
        />
      </ElFormItem>
    </ElForm>
    <p class="symbol-editor-dialog__size-hint">
      默认 128×128 是图标尺寸；要铺满 1440×900 画面，建议定义 1024×640（同 16:10），
      再在图元属性里点「铺满画布」。
    </p>

    <SymbolDraftEditor
      v-if="draft"
      ref="editor"
      :draft="draft"
      :disabled="disabled || saving"
    />

    <details v-if="existing" ref="detail" class="symbol-editor-dialog__detail">
      <summary>引用与变更历史</summary>
      <div class="symbol-editor-dialog__detail-body">
        <AssetReferences :assets="assets" :asset-id="form.id" :disabled="true" />
        <AssetChanges
          ref="changes"
          :asset-id="form.id"
          :load-changes="getGlobalSymbolChanges"
          :current-revision="form.revision"
          :disabled="disabled || saving"
          @restore="emit('restore', $event)"
        />
      </div>
    </details>

    <template #footer>
      <ElButton :disabled="saving" @click="emit('update:modelValue', false)">取消</ElButton>
      <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.symbol-editor-dialog__meta {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 0.8fr) 96px 96px;
  gap: 0 12px;
}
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
.symbol-editor-dialog__detail > summary {
  cursor: pointer;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  list-style: none;
}
.symbol-editor-dialog__detail > summary::-webkit-details-marker {
  display: none;
}
.symbol-editor-dialog__detail > summary::before {
  content: '▸';
  margin-right: 4px;
  font-size: 9px;
}
.symbol-editor-dialog__detail[open] > summary::before {
  content: '▾';
}
.symbol-editor-dialog__detail-body {
  margin-top: 8px;
}
@media (max-width: 720px) {
  .symbol-editor-dialog__meta {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<style>
/* 内容永远不超过视口：超高时只滚对话框主体，标题与保存按钮保持可见。 */
.symbol-editor-dialog .el-dialog__body {
  max-height: calc(100vh - 190px);
  overflow: auto;
}
</style>
