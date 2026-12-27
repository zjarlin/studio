<template>
  <div v-if="promptQueue.length" class="mb-8px grid gap-4px" aria-label="消息队列">
    <div v-for="(item, index) in promptQueue" :key="item.runId" class="flex items-center gap-8px px-8px py-4px rounded-6px bg-[var(--ai-agent-surface)] text-12px text-[var(--ai-agent-muted)]">
      <span class="flex-none w-18px h-18px rounded-full inline-flex items-center justify-center bg-[var(--ai-agent-accent-soft)] text-[var(--ai-agent-accent)] text-11px font-bold">{{ index + 1 }}</span>
      <span class="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{{ item.displayText }}</span>
      <UiButton link type="danger" size="small" @click="emit('removeQueued', item.runId)">移除</UiButton>
    </div>
  </div>

  <div v-if="attachments.length" class="flex flex-wrap gap-6px pb-6px" aria-label="待发送附件">
    <div v-for="attachment in attachments" :key="attachment.localId" class="inline-flex items-center gap-4px max-w-full px-6px py-3px rounded-6px bg-[var(--ai-agent-surface)] border-1px border-solid border-[var(--ai-agent-border)] text-11px">
      <span class="max-w-220px overflow-hidden text-ellipsis whitespace-nowrap" :title="attachment.name">
        {{ attachment.name }} · {{ formatFileSize(attachment.size) }}
      </span>
      <span v-if="attachment.status === 'uploading'" class="text-[var(--ai-agent-accent)]">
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
