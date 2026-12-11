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
  <ElCard class="page-content-wrap" shadow="never" :body-style="bodyStyle">
    <template v-if="title || $slots.header" #header>
      <div class="page-content-header">
        <span v-if="title" class="page-content-title">{{ title }}</span>
        <ElTooltip v-if="message" effect="dark" placement="right">
          <template #content>
            <div class="page-content-message">{{ message }}</div>
          </template>
          <Icon :size="14" class="page-content-icon" icon="ep:question-filled" />
        </ElTooltip>
        <div class="page-content-extra"><slot name="header" /></div>
      </div>
    </template>
    <slot />
  </ElCard>
</template>

<style scoped>
.page-content-wrap {
  margin-bottom: 15px;
}

.page-content-header {
  display: flex;
  align-items: center;
}

.page-content-title {
  font-size: 16px;
  font-weight: 700;
}

.page-content-icon {
  margin-left: 5px;
}

.page-content-message {
  max-width: 200px;
}

.page-content-extra {
  display: flex;
  flex-grow: 1;
  padding-left: 20px;
}
</style>
