<template>
  <div class="structured-fill-input">
    <el-input
      v-model="inputText"
      :disabled="disabled || loading"
      :rows="3"
      clearable
      placeholder="输入自然语言表单内容"
      type="textarea"
    />
    <el-tooltip content="结构化回填" placement="top">
      <el-button
        :disabled="disabled || loading"
        :loading="loading"
        class="structured-fill-input__button"
        type="primary"
        @click="handleFill"
      >
        <Icon icon="ep:magic-stick" />
      </el-button>
    </el-tooltip>
  </div>
</template>

<script setup lang="ts">
import { LlmAgentApi } from '@/api/system/llm'
import type { FormField, FormFillRespVO } from '@/api/system/llm'

defineOptions({ name: 'StructuredFillInput' })

const props = defineProps<{
  formKey: string
  formName: string
  fields: FormField[]
  currentValues: Record<string, any>
  modelConfigId?: number
  disabled?: boolean
}>()

const emit = defineEmits<{
  apply: [values: Record<string, any>, result: FormFillRespVO]
}>()

const message = useMessage()
const inputText = ref('')
const loading = ref(false)

const handleFill = async () => {
  if (!inputText.value.trim()) {
    message.warning('请输入结构化内容')
    return
  }
  loading.value = true
  try {
    const result = await LlmAgentApi.fillForm({
      formKey: props.formKey,
      formName: props.formName,
      modelConfigId: props.modelConfigId,
      userInput: inputText.value,
      currentValues: props.currentValues,
      fields: props.fields
    })
    const values = result.values || {}
    if (Object.keys(values).length === 0) {
      message.warning((result.warnings || [])[0] || '没有可回填字段')
      return
    }
    emit('apply', values, result)
    if (result.warnings?.length) {
      message.warning(result.warnings.join('；'))
    } else {
      message.success('已回填')
    }
  } finally {
    loading.value = false
  }
}
</script>

<style scoped lang="scss">
.structured-fill-input {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px;
  gap: 8px;
  align-items: stretch;
  width: 100%;

  &__button {
    width: 40px;
    min-width: 40px;
    height: 100%;
    padding: 0;
  }
}
</style>
