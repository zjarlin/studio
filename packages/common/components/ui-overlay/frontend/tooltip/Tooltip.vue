<script setup lang="ts">
import { ElTooltip } from 'element-plus'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'Tooltip' })

withDefaults(defineProps<{ title?: string; message?: string; icon?: string }>(), {
  title: '',
  message: '',
  icon: 'ep:question-filled'
})
</script>

<template>
  <span class="page-label-tooltip">
    <span>{{ title }}</span>
    <ElTooltip :content="message" placement="top">
      <Icon :icon="icon" class="page-label-tooltip-icon" />
    </ElTooltip>
  </span>
</template>

<style scoped>
.page-label-tooltip {
  display: inline-flex;
  align-items: center;
}

.page-label-tooltip-icon {
  position: relative;
  top: 1px;
  margin-left: 1px;
}
</style>
