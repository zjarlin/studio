<!-- 组件页：设备所属产品与模板套用、组件实例装配与扁平化能力一览。 -->
<template>
  <div v-if="config" class="components-page">
    <div v-if="context.kind === 'device'" class="components-toolbar">
      <span class="toolbar-label">所属产品</span>
      <el-select
        v-model="config.productId"
        filterable
        clearable
        placeholder="草稿可不选；启用前必须选择"
        class="product-select"
      >
        <el-option
          v-for="product in products"
          :key="product.id"
          :value="String(product.id)"
          :label="product.name"
        />
      </el-select>
      <el-button
        :disabled="!config.productId"
        :loading="applying"
        :icon="MagicStick"
        @click="applyProduct"
        >应用产品模板</el-button
      >
    </div>

    <div class="components-toolbar components-toolbar--instances">
      <span class="toolbar-label">组件实例</span>
      <el-button size="small" :icon="Plus" @click="addComponent">添加组件实例</el-button>
    </div>
    <el-table
      :data="config.components"
      border
      :empty-text="'暂无组件实例，点击「添加组件实例」开始装配'"
    >
      <el-table-column label="组件键" min-width="130">
        <template #default="{ row }"
          ><el-input v-model="row.key" placeholder="powerMeter"
        /></template>
      </el-table-column>
      <el-table-column label="实例键" min-width="110">
        <template #default="{ row }"
          ><el-input v-model="row.instanceKey" placeholder="main"
        /></template>
      </el-table-column>
      <el-table-column label="显示名称" min-width="130">
        <template #default="{ row }"><el-input v-model="row.title" /></template>
      </el-table-column>
      <el-table-column label="模型版本" min-width="250">
        <template #default="{ row }">
          <el-select
            v-model="row.modelId"
            filterable
            remote
            :remote-method="searchModels"
            :loading="searching"
            placeholder="输入模型键或标题搜索"
            @focus="searchModels('')"
          >
            <el-option
              v-for="m in componentOptions"
              :key="m.id"
              :value="m.id"
              :label="modelOptionLabel(m, latest)"
            >
              <span class="model-option__title">{{ m.title }}</span>
              <span class="model-option__meta"
                >{{ m.key }} · v{{ m.version
                }}<template v-if="isOutdated(m, latest)"> · 旧版</template></span
              >
            </el-option>
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="90">
        <template #default="{ $index }">
          <el-button link type="danger" @click="config.components.splice($index, 1)"
            >移除</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <p class="hint"
      >同一设备可挂多个相同组件，例如 powerMeter.main 与
      powerMeter.aux。已发布模型不可改写；发布新版本后由装配明确选用。</p
    >

    <div class="components-toolbar">
      <span class="toolbar-label">能力一览</span>
      <el-button
        size="small"
        :disabled="context.dirty.value"
        :icon="Download"
        @click="exportDescription"
        >导出设备描述</el-button
      >
    </div>
    <el-table
      :data="context.affordances.value"
      max-height="400"
      :empty-text="'暂无可用的属性、动作或事件，请先选择模型或添加组件'"
    >
      <el-table-column prop="key" label="完整标识" min-width="240" />
      <el-table-column prop="title" label="名称" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">{{
          { PROPERTY: '属性', ACTION: '动作', EVENT: '事件' }[row.kind]
        }}</template>
      </el-table-column>
    </el-table>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Download, MagicStick } from '@element-plus/icons-vue'
import request from '@/config/axios'
import type { AssemblyContext } from './useAssembly'
import { isOutdated, latestVersions, modelOptionLabel } from './modelLibrary.mjs'

const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)
const products = ref<{ id: string; name: string }[]>([])
const applying = ref(false)

/** 每个模型键的最新版本号：选项上标出「旧版」，避免装配时误用历史版本。 */
const latest = computed(() => latestVersions(props.context.models.value))
const searching = ref(false)

/**
 * 组件行的选项直接取共享选项池：搜索后是「搜索结果 + 当前装配已选模型」，
 * 组件行已选的版本一定在里面，不会退化成裸 id。
 */
const componentOptions = computed(() => props.context.modelOptions.value)

/** 远程搜索：模型库跨产品共享，按关键词向服务端要，空关键词拉默认列表。 */
async function searchModels(keyword: string) {
  searching.value = true
  try {
    await props.context.searchModels(keyword)
  } finally {
    searching.value = false
  }
}

function addComponent() {
  config.value?.components.push({
    key: 'component',
    instanceKey: `instance${(config.value?.components.length || 0) + 1}`,
    title: '',
    modelId: ''
  })
}

async function applyProduct() {
  if (!config.value?.productId) return
  await ElMessageBox.confirm(
    '将用产品模板替换当前装配并停止采集，既有历史数据仍保留。',
    '应用产品模板'
  )
  applying.value = true
  try {
    await props.context.applyProduct(config.value.productId)
    ElMessage.success('已复制产品模板，可按实际设备调整')
  } finally {
    applying.value = false
  }
}

async function exportDescription() {
  const document = await props.context.describe()
  const url = URL.createObjectURL(document)
  const link = window.document.createElement('a')
  link.href = url
  link.download = `device-${props.context.view.value!.owner.id}.td.json`
  link.click()
  URL.revokeObjectURL(url)
}

onMounted(async () => {
  if (props.context.kind === 'device') {
    const response = await request.get<{ list: typeof products.value }>({
      url: '/iot/product/page',
      params: { pageNo: 1, pageSize: 100 }
    })
    products.value = response.list
  }
})
</script>
<style scoped>
.components-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.components-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.components-toolbar--instances {
  justify-content: space-between;
}
.toolbar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}
.product-select {
  width: 320px;
  max-width: 100%;
}
.model-option__title {
  margin-right: 8px;
}
.model-option__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
