<script setup lang="ts">
import { ref } from 'vue'
import IndustrialWorkbench from '../../../text3d/industrial/IndustrialWorkbench.vue'
import Text3dWorkbench from '../../../text3d/Text3dWorkbench.vue'

defineOptions({ name: 'ScadaTextTo3dIndex' })
// 默认进入工艺 3D；基础几何保留为兼容入口，已有 v1 草稿与 GLB 仍可读写。
const mode = ref<'industrial' | 'primitive'>('industrial')
</script>

<template>
  <section
    v-meta:id="'scada-text-to-3d'"
    v-meta="{ page: true, name: '文字生成 3D', path: '/scada/text-to-3d', parent: '/scada', group: '组态', componentName: 'ScadaTextTo3dIndex' }" class="text-to-3d-page">
    <el-radio-group v-model="mode" size="small" class="mode-switch" aria-label="文字生成 3D 模式">
      <el-radio-button value="industrial">工艺 3D</el-radio-button>
      <el-radio-button value="primitive">基础几何</el-radio-button>
    </el-radio-group>
    <IndustrialWorkbench v-if="mode === 'industrial'" />
    <Text3dWorkbench v-else />
  </section>
</template>

<style scoped>
.text-to-3d-page { display: flex; flex-direction: column; gap: 12px; }
.mode-switch { align-self: flex-start; }
</style>
