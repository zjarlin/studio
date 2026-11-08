<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ProjectSymbolLibrary from '../graphics/symbol-library/ProjectSymbolLibrary.vue'
import { scadaClient, type ScadaResource } from './desktop'

// 图元工坊的取数容器：只负责按项目拉资产并把保存结果写回，
// 列表、绘制、导入、回收站与校验全部复用 ProjectSymbolLibrary 的单一实现。
const props = defineProps<{
  projectId: string
  disabled?: boolean
  symbolLibrary?: boolean
}>()
const emit = defineEmits<{
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

const assets = ref<ScadaResource[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  const projectId = props.projectId
  if (!projectId) return
  loading.value = true
  error.value = ''
  try {
    const state = await scadaClient.scadaViews({ projectId, action: 'assets' })
    if (projectId !== props.projectId) return
    assets.value = state.assets ?? []
  } catch (cause) {
    if (projectId === props.projectId) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (projectId === props.projectId) loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="symbol-workshop-page" :aria-busy="loading">
    <ElAlert
      v-if="symbolLibrary === false"
      type="info"
      :closable="false"
      title="当前宿主没有提供项目图元资产库，图元工坊不可用。"
    />
    <ElAlert v-else-if="error" type="error" :closable="false" :title="error" />
    <ProjectSymbolLibrary
      v-else
      variant="page"
      :project-id="projectId"
      :assets="assets"
      :disabled="disabled || loading"
      @assets="assets = $event"
      @dirty="emit('dirty', $event)"
      @saving="emit('saving', $event)"
    />
  </div>
</template>

<style scoped>
.symbol-workshop-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
