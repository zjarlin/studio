<template>
  <div v-if="promptQueue.length" class="ai-agent-queue" aria-label="消息队列">
    <div v-for="(item, index) in promptQueue" :key="item.runId" class="ai-agent-queue__item">
      <span class="ai-agent-queue__index">{{ index + 1 }}</span>
      <span class="ai-agent-queue__text">{{ item.displayText }}</span>
      <UiButton link type="danger" size="small" @click="emit('removeQueued', item.runId)">移除</UiButton>
    </div>
  </div>

  <div v-if="attachments.length" class="ai-agent-queue__attachments" aria-label="待发送附件">
    <div v-for="attachment in attachments" :key="attachment.localId" class="ai-agent-queue__attachment">
      <span class="ai-agent-queue__attachment-info" :title="attachment.name">
        {{ attachment.name }} · {{ formatFileSize(attachment.size) }}
      </span>
      <span v-if="attachment.status === 'uploading'" class="ai-agent-queue__attachment-state">
        {{ attachment.progress || 0 }}%
      </span>
      <UiButton
        v-else-if="attachment.status === 'failed'"
        link
        type="danger"
        size="small"
        @click="emit('retryAttachment', attachment.localId)"
      >
        重试
      </UiButton>
      <UiButton link size="small" @click="emit('removeAttachment', attachment.localId)">移除</UiButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { formatFileSize } from './protocol.mjs'
import type { ChatAttachment, QueuedPrompt } from './types'

defineProps<{
  promptQueue: QueuedPrompt[]
  attachments: ChatAttachment[]
}>()
const emit = defineEmits<{
  removeQueued: [runId: string]
  removeAttachment: [localId?: string]
  retryAttachment: [localId?: string]
}>()
</script>

<style scoped>
.ai-agent-queue {
  margin-bottom: 8px;
  display: grid;
  gap: 4px;
}
.ai-agent-queue__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--ai-agent-surface);
  font-size: 12px;
  color: var(--ai-agent-muted);
}
.ai-agent-queue__index {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--ai-agent-accent-soft);
  color: var(--ai-agent-accent);
  font-size: 11px;
  font-weight: 700;
}
.ai-agent-queue__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-agent-queue__attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-bottom: 6px;
}
.ai-agent-queue__attachment {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 3px 6px;
  border-radius: 6px;
  background: var(--ai-agent-surface);
  border: 1px solid var(--ai-agent-border);
  font-size: 11px;
}
.ai-agent-queue__attachment-info {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-agent-queue__attachment-state {
  color: var(--ai-agent-accent);
}
</style>
