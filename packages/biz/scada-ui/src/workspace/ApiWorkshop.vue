<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ApiLibraryPanel from '../graphics/api-library/ApiLibraryPanel.vue'
import { scadaClient, type ScadaResource } from './desktop'

// 接口库的取数容器：只按项目拉资产并把保存结果写回，
// 列表、编辑、测试与归档全部复用 ApiLibraryPanel 的单一实现。
const props = defineProps<{
  projectId: string
  disabled?: boolean
  apiLibrary?: boolean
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
  <div class="api-workshop-page" :aria-busy="loading">
    <ElAlert
      v-if="apiLibrary === false"
      type="info"
      :closable="false"
      title="当前宿主没有提供项目资产库，接口库不可用。"
    />
    <ElAlert v-else-if="error" type="error" :closable="false" :title="error" />
    <ApiLibraryPanel
      v-else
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
.api-workshop-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
