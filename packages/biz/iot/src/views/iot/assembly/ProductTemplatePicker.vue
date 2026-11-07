<!-- 所属产品：设备的模板来源；应用模板会用产品当前组装替换本设备装配。 -->
<template>
  <section v-if="context.kind === 'device' && config" class="product-panel">
    <div class="heading">
      <strong>所属产品</strong>
      <span class="hint">产品提供本体与部件的模板；应用后仍可按现场调整，历史数据不变。</span>
    </div>
    <div class="row">
      <el-select
        v-model="config.productId"
        filterable
        clearable
        placeholder="草稿可不选；启用采集前必须选择"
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
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { MagicStick } from '@element-plus/icons-vue'
import request from '@/config/axios'
import type { AssemblyContext } from './useAssembly'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)
const products = ref<{ id: string; name: string }[]>([])
const applying = ref(false)
onMounted(async () => {
  const response = await request.get<{ list: typeof products.value }>({
    url: '/iot/product/page',
    params: { pageNo: 1, pageSize: 100 }
  })
  products.value = response.list
})
async function applyProduct() {
  if (!config.value?.productId) return
  try {
    await ElMessageBox.confirm(
      '将用产品模板替换当前装配并停止采集，既有历史数据仍保留。',
      '应用产品模板'
    )
  } catch {
    return
  }
  applying.value = true
  try {
    await props.context.applyProduct(config.value.productId)
    ElMessage.success('已复制产品模板，可按实际设备调整')
  } finally {
    applying.value = false
  }
}
</script>
<style scoped>
.product-panel {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.heading,
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.heading {
  align-items: baseline;
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.product-select {
  width: 320px;
  max-width: 100%;
}
</style>
