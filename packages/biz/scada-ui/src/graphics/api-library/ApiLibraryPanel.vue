<script setup lang="ts">
import { computed } from 'vue'
import type { ScadaResource } from '../../runtime/assets.mjs'
import ApiEditDialog from './ApiEditDialog.vue'
import ApiImportDialog from './ApiImportDialog.vue'
import CurlImportDialog from './CurlImportDialog.vue'
import { useApiLibrary } from './use-api-library'

// 接口资产库整页：列表、搜索、新建、编辑、测试、OpenAPI / curl 导入与删除共用一份资产保存链路。
// 组态图元的「接口取值」直接引用这里的资产标识，运行态由 JVM 代发请求。
const props = defineProps<{
  projectId: string
  assets: ScadaResource[]
  disabled?: boolean
}>()
const emit = defineEmits<{
  assets: [assets: ScadaResource[]]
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
  apis,
  filtered,
  openCreate,
  openEdit,
  save
} = useApiLibrary({
  projectId: () => props.projectId,
  assets: () => props.assets,
  disabled: () => Boolean(props.disabled),
  onAssets: (assets) => emit('assets', assets),
  onDirty: (value) => emit('dirty', value),
  onSaving: (value) => emit('saving', value)
})
const existing = computed(() => Boolean(form.id))
const existingCodes = computed(() => apis.value.map((asset) => asset.code))
</script>

<template>
  <section class="api-library">
    <header class="api-library__header">
      <div>
        <h2>接口库</h2>
        <p>
          像 Postman 一样保存「方法 + URL + 请求头 + 请求体」，可以直接导入 OpenAPI。
          画面事件与图元的接口取值都引用这里的资产，URL 与请求体里的
          <code v-pre>{{name}}</code> 从动作 value 取值。
        </p>
      </div>
      <div class="api-library__actions">
        <ElInput v-model="keyword" clearable placeholder="搜索名称、标识或 URL" />
        <ElButton :disabled="disabled || saving" @click="openImport">导入 OpenAPI</ElButton>
        <ElButton :disabled="disabled || saving" @click="openCurl">粘贴 curl</ElButton>
        <ElButton type="primary" :disabled="disabled || saving" @click="openCreate">新建接口</ElButton>
      </div>
    </header>
    <div class="api-library__summary">
      <span>共 {{ apis.length }} 个接口资产</span>
      <span v-if="testError || testResult">最近一次测试结果会保留在编辑对话框里</span>
      <span>图元与画面事件用同一份标识引用，删除被引用的接口会被后端拒绝</span>
    </div>
    <ElTable :data="filtered" class="api-library__table" empty-text="还没有接口资产">
      <ElTableColumn label="方法" width="86">
        <template #default="{ row }">
          <ElTag size="small" effect="plain">{{ row.content.method }}</ElTag>
        </template>
      </ElTableColumn>
      <ElTableColumn label="名称 / 标识" min-width="180">
        <template #default="{ row }">
          <div class="api-library__name">{{ row.name }}</div>
          <code>{{ row.code }}</code>
        </template>
      </ElTableColumn>
      <ElTableColumn label="URL" min-width="260">
        <template #default="{ row }">
          <code class="api-library__url">{{ row.content.url }}</code>
        </template>
      </ElTableColumn>
      <ElTableColumn label="说明" min-width="140" show-overflow-tooltip>
        <template #default="{ row }">{{ row.content.description || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="140" align="right">
        <template #default="{ row }">
          <ElButton link type="primary" :disabled="disabled || saving" @click="openEdit(row)">编辑</ElButton>
          <ElButton link type="danger" :disabled="disabled || saving" @click="remove(row)">删除</ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
    <ApiImportDialog
      v-model="importVisible"
      :busy="importBusy"
      :existing="existingCodes"
      @commit="importOpenApi"
    />
    <CurlImportDialog v-model="curlVisible" @fill="fillFromCurl" />
    <ApiEditDialog
      v-model="dialogVisible"
      :form="form"
      :methods="METHODS"
      :saving="saving"
      :testing="testing"
      :test-result="testResult"
      :test-error="testError"
      :existing="existing"
      @save="save()"
      @test="save(true)"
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
  padding: 14px 16px;
  overflow: auto;
}
.api-library__header {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: space-between;
  align-items: flex-start;
}
.api-library__header h2 {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 600;
}
.api-library__header p {
  margin: 0;
  max-width: 760px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.api-library__actions {
  display: flex;
  gap: 6px;
  align-items: center;
}
.api-library__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.api-library__name {
  font-weight: 500;
}
.api-library__url {
  word-break: break-all;
  font-size: 11px;
}
</style>
