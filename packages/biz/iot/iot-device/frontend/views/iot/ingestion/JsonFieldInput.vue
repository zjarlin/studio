<template>
  <div class="json-field">
    <UiInput
      v-model="draft"
      type="textarea"
      :rows="3"
      :aria-label="label"
      :placeholder="t('iotIngestion.raw')"
      @input="parse"
    />
    <span v-if="error" role="alert">{{ error }}</span>
  </div>
</template>
<script setup lang="ts">
import { UiInput } from '@zjarlin/ui-overlay'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isRecord } from './schema'
const props = defineProps<{ modelValue?: unknown; label: string }>()
const emit = defineEmits<{
  'update:modelValue': [value: unknown]
  validity: [valid: boolean]
  draft: []
}>()
const { t } = useI18n()
const draft = ref('')
const error = ref('')
function parse() {
  emit('draft')
  try {
    const value: unknown = draft.value.trim() ? JSON.parse(draft.value) : undefined
    if (value !== undefined && !isRecord(value)) throw new Error(t('iotIngestion.invalidShape'))
    error.value = ''
    emit('validity', true)
    emit('update:modelValue', value)
  } catch (cause) {
    error.value =
      cause instanceof SyntaxError
        ? t('iotIngestion.invalidJson')
        : String((cause as Error).message)
    emit('validity', false)
  }
}
watch(
  () => props.modelValue,
  (value) => {
    if (error.value) return
    draft.value = value === undefined ? '' : JSON.stringify(value, null, 2)
  },
  { immediate: true }
)
</script>
<style scoped>
.json-field {
  width: 100%;
}
.json-field > span {
  color: var(--el-color-danger);
  font-size: 12px;
}
</style>
