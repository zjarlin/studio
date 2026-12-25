<template>
  <aside class="ai-agent-sidebar">
    <div class="ai-agent-sidebar__header">
      <span class="ai-agent-sidebar__title">对话</span>
      <UiButton size="small" type="primary" @click="emit('new')">+ 新对话</UiButton>
    </div>
    <div class="ai-agent-sidebar__list" @scroll="handleScroll">
      <div
        v-for="conversation in conversations"
        :key="conversation.conversationId"
        class="ai-agent-sidebar__item"
        :class="{ 'is-active': activeConversationId === conversation.conversationId }"
      >
        <button
          type="button"
          class="ai-agent-sidebar__select"
          @click="emit('select', conversation.conversationId)"
        >
          <span class="ai-agent-sidebar__name" :title="conversation.title || '新对话'">
            {{ formatTitle(conversation) }}
          </span>
          <span class="ai-agent-sidebar__time">{{ formatTime(conversation) }}</span>
        </button>
        <UiButton
          class="ai-agent-sidebar__delete"
          link
          type="danger"
          size="small"
          :disabled="streaming || deletingId === conversation.conversationId"
          aria-label="删除对话"
          @click="emit('delete', conversation)"
        >
          {{ deletingId === conversation.conversationId ? '…' : '删除' }}
        </UiButton>
      </div>
      <p v-if="loading" class="ai-agent-sidebar__loading">加载中…</p>
      <p v-else-if="conversations.length === 0" class="ai-agent-sidebar__empty">暂无聊天记录</p>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import type { Conversation } from './types'

defineProps<{
  conversations: Conversation[]
  activeConversationId?: string
  loading: boolean
  deletingId?: string
  streaming: boolean
  formatTitle: (conversation: Conversation) => string
  formatTime: (conversation: Conversation) => string
}>()
const emit = defineEmits<{
  select: [conversationId: string]
  delete: [conversation: Conversation]
  new: []
  loadMore: []
}>()

const handleScroll = (event: Event): void => {
  const element = event.target as HTMLElement
  if (element.scrollHeight - element.scrollTop - element.clientHeight < 80) emit('loadMore')
}
</script>

<style scoped>
.ai-agent-sidebar {
  flex: 0 0 218px;
  width: 218px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid var(--ai-agent-border);
  background: var(--ai-agent-surface);
}
.ai-agent-sidebar__header {
  flex: none;
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 10px 14px;
  font-size: 13px;
  font-weight: 700;
}
.ai-agent-sidebar__header :deep(.el-button) {
  height: 30px;
  border-radius: 7px;
  padding: 0 10px;
  font-weight: 600;
}
.ai-agent-sidebar__list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 8px 14px;
}
.ai-agent-sidebar__item {
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: 8px;
  padding: 1px 2px 1px 0;
}
.ai-agent-sidebar__item:hover {
  background: rgb(255 255 255 / 72%);
}
.ai-agent-sidebar__item.is-active {
  background: var(--ai-agent-accent-soft);
  box-shadow: inset 0 0 0 1px var(--ai-agent-active-border);
}
.ai-agent-sidebar__select {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
  padding: 7px 6px 7px 10px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.ai-agent-sidebar__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--ai-agent-text);
}
.ai-agent-sidebar__time {
  font-size: 11px;
  color: var(--ai-agent-muted);
}
.ai-agent-sidebar__delete {
  flex: none;
  opacity: 0.72;
}
.ai-agent-sidebar__item:hover .ai-agent-sidebar__delete,
.ai-agent-sidebar__item.is-active .ai-agent-sidebar__delete {
  opacity: 1;
}
.ai-agent-sidebar__loading,
.ai-agent-sidebar__empty {
  margin: 16px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--ai-agent-muted);
}
</style>
