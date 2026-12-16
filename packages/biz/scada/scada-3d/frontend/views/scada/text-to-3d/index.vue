<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { ScadaHostApiService } from '@scada-host/api/scadaApi.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { WorkshopAsset } from '../../../graphics/industrial-symbols/catalog'
import IndustrialWorkbench from './industrial/IndustrialWorkbench.vue'

defineOptions({ name: 'ScadaTextTo3dIndex' })
// 页面只保留工艺 3D 工作台；旧 v1 基础几何协议仅作底层历史兼容。
const api = useService(ScadaHostApiService)
const assets = shallowRef<WorkshopAsset[]>([])
const error = ref('')
onMounted(async () => {
  try {
    assets.value = await api.getGlobalSymbols()
  } catch (cause) {
    error.value = String(cause)
  }
})
</script>

<template>
  <section
    v-meta="{ parentName: '组态', name: '文字生成 3D' }"
    class="text-to-3d-page"
  >
    <el-alert v-if="error" :title="error" type="error" />
    <IndustrialWorkbench :assets="assets" />
  </section>
</template>

<style scoped>
.text-to-3d-page { display: flex; flex-direction: column; gap: 12px; }
</style>
