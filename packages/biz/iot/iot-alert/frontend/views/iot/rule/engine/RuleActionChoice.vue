<template>
  <UiCheckbox v-model="model" :disabled="disabled" border
    class="rule-action-choice h-auto items-start mr-0 w-full whitespace-normal !p-[12px_14px] [&_.el-checkbox\_\_input]:mt-[2px]">
    <span class="rule-action-choice__title block font-600">{{ title }}</span>
    <span class="rule-action-choice__desc block mt-[2px] text-muted text-[12px] leading-[18px]">{{ description }}</span>
  </UiCheckbox>
</template>

<script setup lang="ts">
import { UiCheckbox } from '@zjarlin/ui-overlay'
const model = defineModel<boolean>({ required: true })
defineProps<{ title: string; description: string; disabled?: boolean }>()
</script>
