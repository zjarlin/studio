<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { Page, PageContext, PageView } from './page.ts'

const props = defineProps<{
  page: Page
}>()

const route = useRoute()
const view = ref<PageView>()
const error = ref<string>()
const loading = ref(false)
let revision = 0
let controller: AbortController | undefined

async function resolvePage(): Promise<void> {
  const current = ++revision
  controller?.abort()
  controller = new AbortController()
  loading.value = true
  error.value = undefined

  const context: PageContext = {
    params: { ...route.params },
    query: { ...route.query },
    signal: controller.signal
  }

  try {
    const next = await props.page.resolve(context)
    if (current !== revision || controller.signal.aborted) return
    view.value = next
  } catch (cause) {
    if (current !== revision || controller.signal.aborted) return
    error.value = cause instanceof Error ? cause.message : String(cause)
    view.value = undefined
  } finally {
    if (current === revision) loading.value = false
  }
}

watch(
  () => [props.page, route.fullPath] as const,
  () => void resolvePage(),
  { immediate: true }
)

onBeforeUnmount(() => {
  revision++
  controller?.abort()
})
</script>

<template>
  <div v-if="loading && !view" role="status" aria-busy="true">加载中…</div>
  <div v-else-if="error" role="alert">{{ error }}</div>
  <component v-else-if="view" :is="view.component" v-bind="view.props" />
</template>
