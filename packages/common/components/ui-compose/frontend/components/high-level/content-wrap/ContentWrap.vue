<script setup lang="ts">
import type { CSSProperties } from 'vue'
import { ElCard, ElTooltip } from 'element-plus'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'ContentWrap' })

withDefaults(defineProps<{ title?: string; message?: string; bodyStyle?: CSSProperties }>(), {
  title: '',
  message: '',
  bodyStyle: () => ({ padding: '10px' })
})
</script>

<template>
  <ElCard class="page-content-wrap mb-[15px]" shadow="never" :body-style="bodyStyle">
    <template v-if="title || $slots.header" #header>
      <div class="page-content-header flex items-center">
        <span v-if="title" class="page-content-title text-[16px] font-bold">{{ title }}</span>
        <ElTooltip v-if="message" effect="dark" placement="right">
          <template #content>
            <div class="page-content-message max-w-[200px]">{{ message }}</div>
          </template>
          <Icon :size="14" class="page-content-icon ml-[5px]" icon="ep:question-filled" />
        </ElTooltip>
        <div class="page-content-extra flex grow pl-[20px]"><slot name="header" /></div>
      </div>
    </template>
    <slot />
  </ElCard>
</template>
