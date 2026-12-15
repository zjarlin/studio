<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { ScadaHostApiService } from '@scada-host/api/scadaApi.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { WorkshopAsset } from '../../../graphics/industrial-symbols/catalog'
import IndustrialWorkbench from './industrial/IndustrialWorkbench.vue'
import Text3dWorkbench from './Text3dWorkbench.vue'

defineOptions({ name: 'ScadaTextTo3dIndex' })
// 默认进入工艺 3D；基础几何保留为兼容入口，已有 v1 草稿与 GLB 仍可读写。
const mode = ref<'industrial' | 'primitive'>('industrial')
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
    <el-radio-group v-model="mode" size="small" class="mode-switch" aria-label="文字生成 3D 模式">
      <el-radio-button value="industrial">工艺 3D</el-radio-button>
      <el-radio-button value="primitive">基础几何</el-radio-button>
    </el-radio-group>
    <el-alert v-if="error && mode === 'industrial'" :title="error" type="error" />
    <IndustrialWorkbench v-if="mode === 'industrial'" :assets="assets" />
    <Text3dWorkbench v-else />
  </section>
</template>

<style scoped>
.text-to-3d-page { display: flex; flex-direction: column; gap: 12px; }
.mode-switch { align-self: flex-start; }
</style>
