<template>
  <UiFormItem :label="label" class="rule-template-field">
    <UiInput
      :model-value="modelValue"
      type="textarea"
      :rows="2"
      :placeholder="placeholder"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <div class="rule-template-variables flex flex-wrap items-center gap-[6px] mt-[6px]">
      <span class="rule-muted text-muted text-[12px] leading-[20px]">可用变量（点击插入）：</span>
      <UiTag
        v-for="variable in baseVariables"
        :key="variable.code"
        size="small"
        type="info"
        class="rule-variable-tag cursor-pointer"
        :title="variable.description"
        @click="insert(variable.code)"
      >
        {{ '${' + variable.code + '}' }}
      </UiTag>
      <UiPopover
        v-if="factVariables.length > 0"
        placement="bottom-start"
        :width="420"
        trigger="click"
      >
        <template #reference>
          <UiTag size="small" type="success" class="rule-variable-tag cursor-pointer" title="与触发条件同口径的事实变量">
            + 事实变量（{{ factVariables.length }}）
          </UiTag>
        </template>
        <div class="rule-fact-picker">
          <div class="rule-fact-picker__hint text-muted text-[12px] leading-[20px] mb-[6px]">与触发条件下拉同口径，点击插入</div>
          <UiInput v-model="factFilter" size="small" clearable placeholder="搜索名称或事实码" />
          <div class="rule-fact-picker__list max-h-[280px] overflow-y-auto mt-[6px] border-t border-solid border-line-lighter">
            <button
              v-for="variable in filteredFactVariables"
              :key="variable.code"
              type="button"
              class="rule-fact-picker__item flex flex-col items-start gap-[2px] w-full p-[7px_8px] border-x-0 border-t-0 border-b border-solid border-line-lighter bg-transparent text-strong cursor-pointer text-left hover:bg-fill"
              :title="variable.description"
              @click="insert(variable.code)"
            >
              <span class="rule-fact-picker__name max-w-full truncate text-[12px] leading-[18px]">{{ variable.label }}</span>
              <span class="rule-fact-picker__code max-w-full truncate text-muted text-[11px] leading-[16px]">{{ '${' + variable.code + '}' }}</span>
            </button>
            <div v-if="filteredFactVariables.length === 0" class="rule-muted text-muted text-[12px] leading-[20px]">无匹配事实</div>
          </div>
        </div>
      </UiPopover>
      <span v-if="variables.length === 0" class="rule-muted text-muted text-[12px] leading-[20px]">无</span>
    </div>
    <div v-for="warning in warnings" :key="warning" class="rule-template-warning text-warning text-[12px] leading-[20px] mt-[4px]">{{ warning }}</div>
  </UiFormItem>
</template>
<script setup lang="ts">
import { UiFormItem, UiInput, UiTag, UiPopover } from '@zjarlin/ui-overlay'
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
