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
        v-for="variable in baseVariables"
        :key="variable.code"
        size="small"
        type="info"
        class="rule-variable-tag"
        :title="variable.description"
        @click="insert(variable.code)"
      >
        {{ '${' + variable.code + '}' }}
      </el-tag>
      <el-popover
        v-if="factVariables.length > 0"
        placement="bottom-start"
        :width="420"
        trigger="click"
      >
        <template #reference>
          <el-tag size="small" type="success" class="rule-variable-tag" title="与触发条件同口径的事实变量">
            + 事实变量（{{ factVariables.length }}）
          </el-tag>
        </template>
        <div class="rule-fact-picker">
          <div class="rule-fact-picker__hint">与触发条件下拉同口径，点击插入</div>
          <el-input v-model="factFilter" size="small" clearable placeholder="搜索名称或事实码" />
          <div class="rule-fact-picker__list">
            <button
              v-for="variable in filteredFactVariables"
              :key="variable.code"
              type="button"
              class="rule-fact-picker__item"
              :title="variable.description"
              @click="insert(variable.code)"
            >
              <span class="rule-fact-picker__name">{{ variable.label }}</span>
              <span class="rule-fact-picker__code">{{ '${' + variable.code + '}' }}</span>
            </button>
            <div v-if="filteredFactVariables.length === 0" class="rule-muted">无匹配事实</div>
          </div>
        </div>
      </el-popover>
      <span v-if="variables.length === 0" class="rule-muted">无</span>
    </div>
    <div v-for="warning in warnings" :key="warning" class="rule-template-warning">{{ warning }}</div>
  </el-form-item>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { RuleTemplateVariableDefinition } from '../../../../../shared/index.ts'

const props = defineProps<{
  label: string
  modelValue: string
  variables: RuleTemplateVariableDefinition[]
  warnings?: string[]
  placeholder?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const baseVariables = computed(() => props.variables.filter((item) => item.group !== 'FACT'))
const factVariables = computed(() => props.variables.filter((item) => item.group === 'FACT'))
const factFilter = ref('')
const filteredFactVariables = computed(() => {
  const keyword = factFilter.value.trim().toLowerCase()
  if (keyword === '') return factVariables.value
  return factVariables.value.filter(
    (item) => item.code.toLowerCase().includes(keyword) || item.label.toLowerCase().includes(keyword),
  )
})

const insert = (code: string) => {
  emit('update:modelValue', `${props.modelValue}\${${code}}`)
}
</script>
<style scoped src="./rule-form.css"></style>
