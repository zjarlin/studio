<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ScadaAction } from '@scada-kernel/types/scada.ts'
import { graphicsMessages } from './messages'

// 弹窗动作的标题与正文；只负责这两个字段，保存与校验仍由事件绑定编辑器统一处理。
defineProps<{ action: ScadaAction; editing: boolean }>()
const emit = defineEmits<{ update: [patch: Partial<ScadaAction>] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function text(event: Event) {
  return (event.target as HTMLInputElement | HTMLTextAreaElement).value
}
</script>

<template>
  <div class="dialog-action">
    <input
      :value="action.title ?? ''"
      :disabled="!editing"
      :placeholder="t('actionDialogTitle')"
      @change="emit('update', { title: text($event) })"
    />
    <textarea
      :value="action.message ?? ''"
      :disabled="!editing"
      :placeholder="t('actionMessage')"
      @change="emit('update', { message: text($event) })"
    />
  </div>
</template>

<style scoped>
.dialog-action {
  display: grid;
  grid-column: 1 / -1;
  gap: 4px;
}
.dialog-action textarea {
  width: 100%;
  min-height: 64px;
  box-sizing: border-box;
  resize: vertical;
  font: inherit;
}
</style>
