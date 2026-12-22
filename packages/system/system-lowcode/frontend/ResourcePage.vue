<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { LowCodeResourceSummary, LowCodeService } from '@zjarlin/plugin-sdk/frontend'
import DataTable from './DataTable.vue'

type Descriptor = {
  code: string
  title: string
  page: { type: string; title: string; readOnly?: boolean }
}
const props = defineProps<{
  descriptor: Descriptor
  service?: LowCodeService
  auth?: unknown
  hostRowAction?: (action: unknown, row?: Record<string, unknown>) => Promise<boolean>
}>()

const resource = ref<LowCodeResourceSummary>()
const loading = ref(true)
const error = ref('')

onMounted(async () => {
  loading.value = true
  error.value = ''
  try {
    const found = await props.service?.metadata(props.descriptor.code)
    if (!found) throw Error('资源元数据不存在')
    resource.value = found
  } catch (cause) {
    error.value = `页面加载失败：${cause instanceof Error ? cause.message : String(cause)}`
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="lc-page">
    <div v-if="error" class="error" role="alert">{{ error }}</div>
    <div v-loading="loading" class="lc-page-body">
      <DataTable v-if="resource" :resource="resource" :auth="auth as any" :read-only="descriptor.page?.readOnly"
        :host-row-action="hostRowAction" />
    </div>
  </section>
</template>
