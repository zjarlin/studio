<script setup lang="ts">
import { UiTooltip, UiCard } from '@zjarlin/ui-overlay'
import type { CSSProperties } from 'vue'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'ContentWrap' })

withDefaults(defineProps<{ title?: string; message?: string; bodyStyle?: CSSProperties }>(), {
  title: '',
  message: '',
  bodyStyle: () => ({ padding: '10px' })
})
</script>

<template>
  <UiCard class="page-content-wrap mb-[15px]" shadow="never" :body-style="bodyStyle">
    <template v-if="title || $slots.header" #header>
      <div class="page-content-header flex items-center">
        <span v-if="title" class="page-content-title text-[16px] font-bold">{{ title }}</span>
        <UiTooltip v-if="message" effect="dark" placement="right">
          <template #content>
            <div class="page-content-message max-w-[200px]">{{ message }}</div>
          </template>
          <Icon :size="14" class="page-content-icon ml-[5px]" icon="ep:question-filled" />
        </UiTooltip>
        <div class="page-content-extra flex grow pl-[20px]"><slot name="header" /></div>
      </div>
    </template>
    <slot />
  </UiCard>
</template>
