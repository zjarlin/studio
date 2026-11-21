<template>
  <el-form-item :label="label" class="rule-template-field">
    <el-input
      :model-value="modelValue"
      type="textarea"
      :rows="2"
      :placeholder="placeholder"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <div class="rule-template-variables">
      <span class="rule-muted">可用变量（点击插入）：</span>
      <el-tag
        v-for="variable in variables"
        :key="variable.code"
        size="small"
        type="info"
        class="rule-variable-tag"
        :title="variable.description"
        @click="insert(variable.code)"
      >
        {{ '${' + variable.code + '}' }}
      </el-tag>
      <span v-if="variables.length === 0" class="rule-muted">无</span>
    </div>
    <div v-for="warning in warnings" :key="warning" class="rule-template-warning">{{ warning }}</div>
  </el-form-item>
</template>
<script setup lang="ts">
import type { RuleTemplateVariableDefinition } from '../../../../../shared/index.ts'

const props = defineProps<{
  label: string
  modelValue: string
  variables: RuleTemplateVariableDefinition[]
  warnings?: string[]
  placeholder?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const insert = (code: string) => {
  emit('update:modelValue', `${props.modelValue}\${${code}}`)
}
</script>
