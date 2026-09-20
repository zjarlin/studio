<template>
  <div v-if="config" class="model-panel">
    <el-alert title="产品定义设备型号；组件定义可复用能力。点位用于连接物模型属性与设备地址。" type="info" :closable="false" />
    <el-form label-width="110px">
      <el-form-item v-if="context.kind === 'device'" label="所属产品">
        <el-select v-model="config.productId" filterable clearable placeholder="草稿可不选；启用前必须选择" style="width: 350px">
          <el-option v-for="product in products" :key="product.id" :value="String(product.id)" :label="product.name" />
        </el-select>
        <el-button :disabled="!config.productId" class="model-action" @click="applyProduct">应用产品模板</el-button>
      </el-form-item>
      <el-form-item label="本体物模型">
        <el-select v-model="config.modelId" filterable clearable placeholder="选择已发布的模型版本" style="width: 350px">
          <el-option v-for="model in context.models.value" :key="model.id" :value="model.id" :label="modelLabel(model)" />
        </el-select>
        <el-button class="model-action" @click="editModel">新建 / 发布模型</el-button>
        <el-button :disabled="!config.modelId" @click="exportModel">导出模型</el-button>
        <el-button v-if="context.kind === 'device'" :disabled="context.dirty.value" @click="exportDescription">导出设备描述</el-button>
      </el-form-item>
    </el-form>
    <div class="section-actions"><strong>组件装配</strong><el-button @click="addComponent">添加组件实例</el-button></div>
    <el-table :data="config.components" border>
      <el-table-column label="组件键" min-width="130"><template #default="{ row }"><el-input v-model="row.key" placeholder="powerMeter" /></template></el-table-column>
      <el-table-column label="实例键" min-width="110"><template #default="{ row }"><el-input v-model="row.instanceKey" placeholder="main" /></template></el-table-column>
      <el-table-column label="显示名称" min-width="130"><template #default="{ row }"><el-input v-model="row.title" /></template></el-table-column>
      <el-table-column label="模型版本" min-width="250"><template #default="{ row }"><el-select v-model="row.modelId" filterable><el-option v-for="m in context.models.value" :key="m.id" :value="m.id" :label="modelLabel(m)" /></el-select></template></el-table-column>
      <el-table-column label="操作" width="90"><template #default="{ $index }"><el-button link type="danger" @click="config.components.splice($index, 1)">移除</el-button></template></el-table-column>
    </el-table>
    <p class="hint">同一设备可挂多个相同组件，例如 powerMeter.main 与 powerMeter.aux。已发布模型不可改写；发布新版本后由装配明确选用。</p>
    <el-table :data="context.affordances.value" max-height="400">
      <el-table-column prop="key" label="完整标识" min-width="240" /><el-table-column prop="title" label="名称" />
      <el-table-column label="类型"><template #default="{ row }">{{ { PROPERTY: '属性', ACTION: '动作', EVENT: '事件' }[row.kind] }}</template></el-table-column>
    </el-table>
    <el-dialog v-model="editorOpen" title="发布标准物模型" width="850px" append-to-body destroy-on-close>
      <el-form label-position="top"><el-form-item label="模型键"><el-input v-model="modelKey" placeholder="例如 powerMeter" /></el-form-item>
        <el-form-item label="WoT Thing Model 文档"><el-input v-model="document" type="textarea" :rows="19" /></el-form-item></el-form>
      <input ref="fileInput" type="file" accept="application/json,.json,.tm.json" hidden @change="importModel" />
      <template #footer><el-button @click="fileInput?.click()">导入 JSON</el-button><el-button @click="editorOpen = false">取消</el-button><el-button type="primary" :loading="publishing" @click="publish">发布并选择</el-button></template>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import request from '@/config/axios'
import type { AssemblyContext } from './useAssembly'
import type { ModelDocument } from './types'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)
const products = ref<{ id: string; name: string }[]>([])
const editorOpen = ref(false), publishing = ref(false), modelKey = ref(''), document = ref('')
const fileInput = ref<HTMLInputElement>()
const modelLabel = (model: ModelDocument) => `${model.title} · ${model.key} · v${model.version}`
function addComponent() { config.value?.components.push({ key: 'component', instanceKey: `instance${(config.value?.components.length || 0) + 1}`, title: '', modelId: '' }) }
function editModel() {
  const selected = props.context.models.value.find((m) => m.id === config.value?.modelId)
  modelKey.value = selected?.key || ''
  document.value = selected ? JSON.stringify(JSON.parse(selected.document), null, 2) : JSON.stringify({ '@context': 'https://www.w3.org/2022/wot/td/v1.1', '@type': 'tm:ThingModel', title: '设备模型', properties: { temperature: { title: '温度', type: 'number', unit: '°C', readOnly: true } }, actions: {}, events: {} }, null, 2)
  editorOpen.value = true
}
async function publish() {
  publishing.value = true
  try { const model = await props.context.publish(modelKey.value, document.value); config.value!.modelId = model.id; editorOpen.value = false; ElMessage.success('模型已发布，请保存装配') }
  finally { publishing.value = false }
}
async function importModel(event: Event) { const file = (event.target as HTMLInputElement).files?.[0]; if (file) document.value = await file.text() }
function exportModel() {
  const selected = props.context.models.value.find((m) => m.id === config.value?.modelId)
  if (!selected) return
  const url = URL.createObjectURL(new Blob([selected.document], { type: 'application/json' }))
  const link = documentElement(url, `${selected.key}.v${selected.version}.tm.json`); link.click(); URL.revokeObjectURL(url)
}
function documentElement(url: string, name: string) { const link = window.document.createElement('a'); link.href = url; link.download = name; return link }
async function exportDescription() {
  const document = await props.context.describe()
  const url = URL.createObjectURL(document)
  documentElement(url, `device-${props.context.view.value!.owner.id}.td.json`).click()
  URL.revokeObjectURL(url)
}
async function applyProduct() {
  if (!config.value?.productId) return
  await ElMessageBox.confirm('将用产品模板替换当前装配并停止采集，既有历史数据仍保留。', '应用产品模板')
  await props.context.applyProduct(config.value.productId)
  ElMessage.success('已复制产品模板，可按实际设备调整')
}
onMounted(async () => {
  if (props.context.kind === 'device') {
    const response = await request.get<{ list: typeof products.value }>({ url: '/iot/product/page', params: { pageNo: 1, pageSize: 100 } })
    products.value = response.list
  }
})
</script>
<style scoped>
.model-panel { display: grid; gap: 18px; }.model-action { margin-left: 12px; }.section-actions { display: flex; align-items: center; justify-content: space-between; }.hint { color: var(--el-text-color-secondary); margin: 0; }
</style>
