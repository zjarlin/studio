<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  modelValue?: string | Date | Array<string | Date> | null
  type?: 'date' | 'datetime' | 'datetimerange' | 'daterange'
  valueFormat?: string
  startPlaceholder?: string
  endPlaceholder?: string
  rangeSeparator?: string
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  size?: string
  ariaLabel?: string
}>(), {
  modelValue: '', type: 'date', valueFormat: 'YYYY-MM-DD', startPlaceholder: '开始', endPlaceholder: '结束',
  rangeSeparator: '→', placeholder: '选择日期', disabled: false, clearable: true
})
const emit = defineEmits<{ 'update:modelValue': [value: string | string[] | null]; change: [value: string | string[] | null] }>()
const isRange = computed(() => props.type === 'datetimerange' || props.type === 'daterange')
const withTime = computed(() => props.type === 'datetime' || props.type === 'datetimerange')

function pad(value: number) { return String(value).padStart(2, '0') }
function formatDate(date: Date) {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return withTime.value ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` : day
}
function inputValue(value: string | Date | undefined) {
  if (!value) return ''
  if (typeof value === 'string') {
    const normalized = value.replace(' ', 'T')
    return withTime.value ? normalized.slice(0, 16) : normalized.slice(0, 10)
  }
  const day = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  return withTime.value ? `${day}T${pad(value.getHours())}:${pad(value.getMinutes())}` : day
}
function output(value: string) {
  if (!value) return null
  if (props.valueFormat) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return formatDate(date)
  }
  return withTime.value ? value.replace('T', ' ') : value
}
const rangeValues = computed<[string, string]>(() => {
  const values = Array.isArray(props.modelValue) ? props.modelValue : []
  return [inputValue(values[0]), inputValue(values[1])]
})
function changeSingle(event: Event) {
  const value = output((event.target as HTMLInputElement).value)
  emit('update:modelValue', value)
  emit('change', value)
}
function changeRange(index: 0 | 1, event: Event) {
  const values: [string, string] = [rangeValues.value[0], rangeValues.value[1]]
  values[index] = output((event.target as HTMLInputElement).value) ?? ''
  const next = values.some(Boolean) ? values : null
  emit('update:modelValue', next)
  emit('change', next)
}
function clear() { emit('update:modelValue', null); emit('change', null) }
</script>

<template>
  <div :class="['bui-date', 'el-date-editor', isRange ? 'is-range' : '']">
    <template v-if="isRange">
      <div class="bui-input__wrapper" style="gap:4px"><input class="bui-input__inner" :type="withTime ? 'datetime-local' : 'date'" :value="rangeValues[0]" :disabled="disabled" :placeholder="startPlaceholder" :aria-label="ariaLabel || startPlaceholder" @change="changeRange(0, $event)" /><span style="color:var(--bui-faint)">{{ rangeSeparator }}</span><input class="bui-input__inner" :type="withTime ? 'datetime-local' : 'date'" :value="rangeValues[1]" :disabled="disabled" :placeholder="endPlaceholder" :aria-label="ariaLabel || endPlaceholder" @change="changeRange(1, $event)" /><button v-if="clearable && rangeValues.some(Boolean)" type="button" class="bui-button is-text is-small" aria-label="清除" @click="clear">×</button></div>
    </template>
    <div v-else class="bui-input__wrapper"><input class="bui-input__inner" :type="withTime ? 'datetime-local' : 'date'" :value="inputValue(modelValue as string | Date | undefined)" :disabled="disabled" :placeholder="placeholder" :aria-label="ariaLabel || placeholder" @change="changeSingle" /><button v-if="clearable && modelValue" type="button" class="bui-button is-text is-small" aria-label="清除" @click="clear">×</button></div>
  </div>
</template>
