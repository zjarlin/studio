<template>
  <div class="ai-agent-message" :class="`is-${message.role}`">
    <div class="ai-agent-message__avatar">
      <img
        v-if="message.role === 'assistant'"
        :src="assistantAvatar"
        :alt="assistantName"
        class="ai-agent-message__avatar-image"
      />
      <img v-else-if="userAvatar" :src="userAvatar" alt="" class="ai-agent-message__avatar-image" />
      <span v-else class="ai-agent-message__avatar-fallback">你</span>
    </div>

    <div class="ai-agent-message__bubble">
      <div class="ai-agent-message__meta">
        <span>{{ message.role === 'assistant' ? assistantName : '你' }}</span>
        <span v-if="message.status" class="ai-agent-message__status">· {{ message.status }}</span>
        <span v-if="message.scene" class="ai-agent-message__scene">场景：{{ formatSceneName(message.scene) }}</span>
      </div>

      <div v-if="message.content" class="ai-agent-message__content">
        <div
          v-if="message.role === 'assistant'"
          class="ai-agent-message__markdown"
          v-html="renderedContent"
        ></div>
        <p v-else class="ai-agent-message__plain">{{ message.content }}</p>
      </div>

      <div v-if="message.attachments?.length" class="ai-agent-message__attachments">
        <span
          v-for="attachment in message.attachments"
          :key="attachment.id || attachment.localId || attachment.name"
          class="ai-agent-message__attachment"
          :title="attachment.name"
        >
          {{ attachment.name }} · {{ formatFileSize(attachment.size) }}
        </span>
      </div>

      <ChatKnowledgeContext v-if="message.knowledgeContext" :context="message.knowledgeContext" />

      <ul v-if="message.toolEvents.length" class="ai-agent-message__tools">
        <li v-for="event in message.toolEvents" :key="event.id" :class="`is-${event.type}`">
          {{ event.text }}
        </li>
      </ul>

      <ChatWriteReview
        v-if="message.structuredOutput"
        :payload="message.structuredOutput"
        :executing="message.writeExecuting"
        :disabled="message.status === '执行中'"
        @confirm="(tables) => emit('confirm', message, tables)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
// markdown-it 在宿主工程中已有依赖，这里只做渲染，不引入第二套样式体系。
import MarkdownIt from 'markdown-it'
import ChatKnowledgeContext from './ChatKnowledgeContext.vue'
import ChatWriteReview from './ChatWriteReview.vue'
import { formatFileSize } from './protocol.mjs'
import type { ChatMessage } from './types'

const props = defineProps<{
  message: ChatMessage
  assistantName: string
  assistantAvatar: string
  userAvatar?: string
  sceneName?: (scene?: string) => string
}>()
const emit = defineEmits<{
  confirm: [message: ChatMessage, tables: Array<{ key: string; rows: Array<Record<string, unknown>> }>]
}>()

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true })
const renderedContent = computed(() => markdown.render(props.message.content || ''))
const formatSceneName = (scene?: string): string => props.sceneName?.(scene) || scene || ''
</script>

<style scoped>
.ai-agent-message {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.ai-agent-message.is-user {
  flex-direction: row-reverse;
}
.ai-agent-message__avatar {
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.ai-agent-message__avatar-image {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: cover;
  background: #fff;
  box-shadow: 0 2px 8px rgb(15 23 42 / 12%);
}
.ai-agent-message__avatar-fallback {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--ai-agent-accent-soft);
  color: var(--ai-agent-accent);
  font-size: 12px;
  font-weight: 700;
}
.ai-agent-message__bubble {
  max-width: min(760px, 82%);
  min-width: 0;
  padding: 10px 13px;
  border-radius: 12px;
  background: var(--ai-agent-surface-raised);
  border: 1px solid var(--ai-agent-border);
  box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
}
.ai-agent-message.is-user .ai-agent-message__bubble {
  background: var(--ai-agent-accent-soft);
  border-color: var(--ai-agent-active-border);
}
.ai-agent-message__meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ai-agent-text);
}
.ai-agent-message__status,
.ai-agent-message__scene {
  font-weight: 400;
  color: var(--ai-agent-muted);
}
.ai-agent-message__scene {
  margin-left: auto;
  font-size: 11px;
}
.ai-agent-message__content {
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--ai-agent-text);
  overflow-wrap: anywhere;
}
.ai-agent-message__plain {
  margin: 0;
  white-space: pre-wrap;
}
.ai-agent-message__markdown :deep(p) {
  margin: 0 0 8px;
}
.ai-agent-message__markdown :deep(p:last-child) {
  margin-bottom: 0;
}
.ai-agent-message__markdown :deep(pre) {
  overflow-x: auto;
  padding: 10px;
  border-radius: 8px;
  background: #0f172a;
  color: #e2e8f0;
}
.ai-agent-message__markdown :deep(code) {
  font-size: 12px;
}
.ai-agent-message__markdown :deep(a) {
  color: var(--ai-agent-accent);
}
.ai-agent-message__attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.ai-agent-message__attachment {
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--ai-agent-surface);
  border: 1px solid var(--ai-agent-border);
  color: var(--ai-agent-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-agent-message__tools {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 4px;
  font-size: 11px;
  color: var(--ai-agent-muted);
}
.ai-agent-message__tools li::before {
  content: '·';
  margin-right: 5px;
  color: var(--ai-agent-accent);
}
.ai-agent-message__tools li.is-tool_error {
  color: #d93025;
}
</style>
