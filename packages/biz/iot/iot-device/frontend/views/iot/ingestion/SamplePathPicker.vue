<template>
  <div v-if="options.length" class="sample-path">
    <UiSelect
      :model-value="modelValue || ''"
      filterable
      clearable
      :aria-label="t('iotIngestion.samplePath')"
      :placeholder="t('iotIngestion.samplePath')"
      @update:model-value="emit('update:modelValue', String($event || ''))"
    >
      <UiOption v-for="item in options" :key="item.path" :label="item.label" :value="item.path" />
    </UiSelect>
    <span class="sample-hint">{{ t('iotIngestion.sampleHint') }}</span>
  </div>
</template>
<script setup lang="ts">
import { UiSelect, UiOption } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PathOption } from './pickerTypes'

const props = defineProps<{ sample: unknown; basePath?: string; modelValue?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()

/** 记录内字段要相对样例的单条记录取路径，否则会把 records.0.xxx 这种根路径写进运行时配置。 */
const base = computed<unknown>(() => {
  if (!props.basePath) return props.sample
  return props.basePath
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((value, segment) => {
      if (value === null || typeof value !== 'object') return undefined
      return (value as Record<string, unknown>)[segment]
    }, props.sample)
})

const options = computed<PathOption[]>(() => {
  const result: PathOption[] = []
  const walk = (value: unknown, path: string, depth: number) => {
    if (depth > 5 || result.length >= 60) return
    if (Array.isArray(value)) {
      value.slice(0, 6).forEach((item, index) =>
        walk(item, path ? `${path}.${index}` : String(index), depth + 1)
      )
      return
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const next = path ? `${path}.${key}` : key
        if (child !== null && typeof child === 'object') {
          result.push({ path: next, label: `${next} (${Array.isArray(child) ? '[]' : '{}'})` })
          walk(child, next, depth + 1)
        } else {
          result.push({ path: next, label: `${next} = ${String(child)}` })
        }
      }
      return
    }
    if (path) result.push({ path, label: `${path} = ${String(value)}` })
  }
  walk(base.value, '', 0)
  return result
})
</script>
<style scoped>
.sample-path {
  display: grid;
  gap: 4px;
  margin-top: 6px;
}
.sample-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
