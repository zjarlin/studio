<script setup lang="ts">
import { CardMatrix } from '@ui-kit/components/CardMatrix'
import { computed, nextTick, ref, watch, type Component } from 'vue'
import type { ApiAsset, ApiLibraryPorts } from '../types'
import { useApiLibrary } from '../composables/use-api-library'
import { API_MATRIX_PAGE_SIZES, matrixPage } from '../api-matrix.mjs'
import ApiAssetCard from './ApiAssetCard.vue'
import ApiEditDialog from './ApiEditDialog.vue'
import ApiImportDialog from './ApiImportDialog.vue'
import CurlImportDialog from './CurlImportDialog.vue'

// 接口库整页：矩阵、搜索、新建、编辑、测试、OpenAPI / curl 导入与删除共用一份资产保存链路。
// 资产从哪来（项目、应用、工作区）由宿主传入，包只按 API 类型过滤并使用注入的端口落库/调用。
// 展示成卡片矩阵而不是表格：接口资产的识别点是「方法 + 名称 + URL」这一组短信息，
// 表格的固定列宽会把长 URL 压成省略号，矩阵按内容自适应反而一眼能扫完整地址。
const props = withDefaults(
  defineProps<{
    /** 调用上下文标识；变化时自动关闭对话框并清空草稿。 */
    contextId: string
    assets: ApiAsset[]
    disabled?: boolean
    /** 宿主端口：保存、删除与在线调用；缺任意一项都无法工作。 */
    ports: ApiLibraryPorts
    /** 调用逻辑编辑器（可选）：宿主已有 Monaco 时传进来；不传则用纯文本域。 */
    logicEditor?: Component
    /** 左侧分栏选中的接口标识：矩阵里该条高亮并滚到可见处。 */
    selectedCode?: string
  }>(),
  { disabled: false, selectedCode: '' }
)
const emit = defineEmits<{
  assets: [assets: ApiAsset[]]
  dirty: [value: boolean]
  saving: [value: boolean]
}>()
const {
  METHODS,
  importVisible,
  importBusy,
  openImport,
  importOpenApi,
  curlVisible,
  openCurl,
  fillFromCurl,
  remove,
  keyword,
  dialogVisible,
  form,
  saving,
  testing,
  testResult,
  testError,
  logicRunning,
  logicResult,
  logicError,
  runLogicTest,
  apis,
  filtered,
  openCreate,
  openEdit,
  save
} = useApiLibrary({
  contextId: () => props.contextId,
  assets: () => props.assets,
  disabled: () => Boolean(props.disabled),
  onAssets: (assets) => emit('assets', assets),
  onDirty: (value) => emit('dirty', value),
  onSaving: (value) => emit('saving', value),
  ports: props.ports
})
const existing = computed(() => Boolean(form.id))
const existingCodes = computed(() => apis.value.map((asset) => asset.code))

// 分页只保存「第几页 + 每页几条」两项状态；越界收敛由 matrixPage 负责，
// 搜索后条目变少时页码会自动落到最后一页，不会留下空矩阵。
const page = ref(1)
const pageSize = ref(API_MATRIX_PAGE_SIZES[1])
const view = computed(() => matrixPage(filtered.value, page.value, pageSize.value))
watch(view, (next) => {
  if (next.page !== page.value) page.value = next.page
})
// 换关键字是从头找，不该停在上一轮的页码上。
watch(keyword, () => {
  page.value = 1
})

const matrix = ref<InstanceType<typeof CardMatrix> | null>(null)
// 分栏选中的条目可能在别的页：先翻到它所在的页，再滚到可见处。
// 只跟选中项与资产数量：跟着当前页 items 走会让用户一翻页就被弹回来。
watch([() => props.selectedCode, () => filtered.value.length], async ([code]) => {
  if (!code) return
  const index = filtered.value.findIndex((asset) => asset.code === code)
  if (index < 0) return
  const target = Math.floor(index / pageSize.value) + 1
  if (target !== page.value) page.value = target
  await nextTick()
  const element = matrix.value?.$el as HTMLElement | undefined
  const cards = Array.from(element?.querySelectorAll<HTMLElement>('[data-asset-code]') ?? [])
  cards.find((card) => card.dataset.assetCode === code)?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <section class="api-library">
    <header class="api-library__header">
      <h2>接口库</h2>
      <div class="api-library__actions">
        <ElInput v-model="keyword" clearable placeholder="搜索名称、标识或 URL" />
        <ElButton :disabled="disabled || saving" @click="openImport">导入 OpenAPI</ElButton>
        <ElButton :disabled="disabled || saving" @click="openCurl">粘贴 curl</ElButton>
        <ElButton type="primary" :disabled="disabled || saving" @click="openCreate"
          >新建接口</ElButton
        >
      </div>
    </header>
    <div class="api-library__summary">
      <span>共 {{ apis.length }} 个接口资产</span>
      <span v-if="filtered.length !== apis.length">当前筛选命中 {{ filtered.length }} 个</span>
    </div>
    <CardMatrix v-if="view.items.length" ref="matrix">
      <ApiAssetCard
        v-for="asset in view.items"
        :key="asset.id"
        :asset="asset"
        :disabled="disabled || saving"
        :selected="asset.code === selectedCode"
        @edit="openEdit"
        @remove="remove"
      />
    </CardMatrix>
    <ElEmpty v-else :description="keyword.trim() ? '没有匹配的接口资产' : '还没有接口资产'" />
    <div v-if="view.pageCount > 1" class="api-library__pager">
      <span class="api-library__range">
        第 {{ view.start }}–{{ view.end }} 条 / 共 {{ view.total }} 条
      </span>
      <ElPagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :page-sizes="API_MATRIX_PAGE_SIZES"
        :total="view.total"
        layout="sizes, prev, pager, next"
        background
      />
    </div>
    <ApiImportDialog
      v-model="importVisible"
      :busy="importBusy"
      :existing="existingCodes"
      @commit="importOpenApi"
    />
    <CurlImportDialog v-model="curlVisible" :refine="ports.refineCurl" @fill="fillFromCurl" />
    <ApiEditDialog
      v-model="dialogVisible"
      :form="form"
      :methods="METHODS"
      :saving="saving"
      :testing="testing"
      :test-result="testResult"
      :test-error="testError"
      :existing="existing"
      :logic-editor="logicEditor"
      :logic-running="logicRunning"
      :logic-result="logicResult"
      :logic-error="logicError"
      @save="save()"
      @test="save(true)"
      @test-logic="runLogicTest()"
    />
  </section>
</template>

<style scoped>
.api-library {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 20px;
  overflow: auto;
}
.api-library__header {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: space-between;
  align-items: center;
}
.api-library__header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.api-library__actions {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
  gap: 6px;
  align-items: center;
}
.api-library__actions .el-input {
  width: 260px;
  max-width: 100%;
}
.api-library__actions .el-button {
  margin-left: 0;
}
.api-library__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.api-library__pager {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: flex-end;
  align-items: center;
}
.api-library__range {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
</style>
