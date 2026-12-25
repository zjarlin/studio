<!--
  有效物模型：产品没有自己的第二份字段，直接把成套清单里各组件的物模型按实例前缀并集返回。
  这里只负责取数与展示，编辑仍在组件库和模型库，避免出现第二份物模型维护入口。
-->
<template>
  <section class="effective" :aria-label="t('iotSetup.effectiveModel')">
    <div class="heading">
      <strong>{{ t('iotSetup.effectiveModel') }}</strong>
      <span class="spacer" />
      <UiButton size="small" :icon="'ep:refresh'" :loading="loading" @click="load">
        {{ t('iotSetup.effectiveModelReload') }}
      </UiButton>
      <UiButton
        size="small"
        type="primary"
        plain
        :icon="'ep:view'"
        :disabled="!document"
        @click="preview = true"
      >
        {{ t('iotSetup.effectiveModelPreview') }}
      </UiButton>
      <UiButton size="small" :icon="'ep:download'" :disabled="!document" @click="download">
        {{ t('iotSetup.effectiveModelExport') }}
      </UiButton>
    </div>
    <UiAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <div class="summary">
      <UiTag size="small" type="info" effect="light" round>{{
        t('iotSetup.effectiveProperties', { count: counts.properties })
      }}</UiTag>
      <UiTag size="small" type="info" effect="light" round>{{
        t('iotSetup.effectiveActions', { count: counts.actions })
      }}</UiTag>
      <UiTag size="small" type="info" effect="light" round>{{
        t('iotSetup.effectiveEvents', { count: counts.events })
      }}</UiTag>
      <span class="note">{{ t('iotSetup.effectiveModelHint') }}</span>
    </div>
    <UiDialog
      v-model="preview"
      :title="t('iotSetup.effectiveModel')"
      width="min(880px, 96vw)"
      append-to-body
    >
      <pre class="document">{{ document }}</pre>
    </UiDialog>
  </section>
</template>
<script setup lang="ts">
import { UiButton, UiAlert, UiTag, UiDialog } from '@zjarlin/ui-overlay'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AssemblyContext } from '../shared/useAssembly'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const document = ref('')
const loading = ref(false)
const error = ref('')
const preview = ref(false)

/** 统计只用于让人一眼看到并集规模；字段本身以服务端返回的文档为准。 */
const counts = computed(() => {
  const empty = { properties: 0, actions: 0, events: 0 }
  if (!document.value) return empty
  try {
    const parsed = JSON.parse(document.value) as Record<string, unknown>
    const size = (section: string) =>
      parsed[section] && typeof parsed[section] === 'object'
        ? Object.keys(parsed[section] as Record<string, unknown>).length
        : 0
    return {
      properties: size('properties'),
      actions: size('actions'),
      events: size('events')
    }
  } catch {
    return empty
  }
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await props.context.effectiveModel()
    document.value = response
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

function download() {
  if (!document.value) return
  const blob = new Blob([document.value], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = `${props.context.kind === 'product' ? 'product' : 'device'}.tm.json`
  link.click()
  URL.revokeObjectURL(url)
}

// 勾选、数量或本体模型变化都会改变并集；保存成功后重新取一次。
watch(() => props.context.view.value?.revision, load)
onMounted(load)
</script>
<style scoped>
.effective {
  display: grid;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}
.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.spacer {
  flex: 1 1 auto;
}
.summary {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.note {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.document {
  max-height: 60vh;
  overflow: auto;
  margin: 0;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
