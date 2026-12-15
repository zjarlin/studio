<script setup lang="ts">
import { ref } from 'vue'
import { ElIcon, ElTooltip, type TooltipInstance } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'Tooltip' })

const tooltip = ref<TooltipInstance>()

withDefaults(defineProps<{ title?: string; message?: string; icon?: string }>(), {
  title: '',
  message: '',
  icon: 'ep:question-filled'
})
</script>

<template>
  <span class="page-label-tooltip inline-flex items-center gap-1 align-middle">
    <span v-if="title">{{ title }}</span>
    <ElTooltip
      v-if="message"
      ref="tooltip"
      :content="message"
      :trigger="['hover', 'focus']"
      :trigger-keys="[]"
      :popper-style="{ maxWidth: 'min(320px, 90vw)', overflowWrap: 'anywhere', lineHeight: '1.6' }"
      placement="top"
      effect="light"
    >
      <button
        type="button"
        class="page-label-tooltip-icon inline-flex h-[24px] w-[24px] cursor-help items-center justify-center border-0 bg-transparent p-0 text-muted hover:text-primary focus-visible:text-primary"
        :aria-label="message"
        @click.stop="tooltip?.onOpen()"
        @keydown.esc.stop="tooltip?.hide()"
      >
        <ElIcon v-if="icon === 'ep:question-filled'" :size="15" aria-hidden="true"><QuestionFilled /></ElIcon>
        <Icon v-else :icon="icon" :size="15" aria-hidden="true" />
      </button>
    </ElTooltip>
  </span>
</template>
