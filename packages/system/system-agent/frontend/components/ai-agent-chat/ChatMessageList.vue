<template>
  <div class="ai-agent-messages">
    <div ref="scrollRef" class="ai-agent-messages__scroll" @scroll="handleScroll">
      <ChatMessageItem
        v-for="message in messages"
        :key="message.id"
        :message="message"
        :assistant-name="assistantName"
        :assistant-avatar="assistantAvatar"
        :user-avatar="userAvatar"
        :scene-name="sceneName"
        @confirm="(item, tables) => emit('confirm', item, tables)"
      />
    </div>
    <UiButton
      v-if="showGoBottom"
      class="ai-agent-messages__go-bottom"
      circle
      size="small"
      title="回到最新消息"
      @click="scrollToBottom(true)"
    >
      ↓
    </UiButton>
  </div>
</template>

<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { nextTick, ref, watch } from 'vue'
import ChatMessageItem from './ChatMessageItem.vue'
import type { ChatMessage } from './types'

const props = defineProps<{
  messages: ChatMessage[]
  assistantName: string
  assistantAvatar: string
  userAvatar?: string
  sceneName?: (scene?: string) => string
}>()
const emit = defineEmits<{
  confirm: [message: ChatMessage, tables: Array<{ key: string; rows: Array<Record<string, unknown>> }>]
}>()

const scrollRef = ref<HTMLElement>()
const showGoBottom = ref(false)

const isNearBottom = (): boolean => {
  const element = scrollRef.value
  if (!element) return true
  return element.scrollHeight - element.scrollTop - element.clientHeight < 80
}

const scrollToBottom = (force = false): void => {
  const element = scrollRef.value
  if (!element) return
  if (!force && !isNearBottom()) {
    showGoBottom.value = true
    return
  }
  element.scrollTop = element.scrollHeight
  showGoBottom.value = false
}

const handleScroll = (): void => {
  showGoBottom.value = !isNearBottom()
}

watch(
  () => props.messages.map((item) => `${item.id}:${item.content.length}:${item.status || ''}`).join('|'),
  () => nextTick(() => scrollToBottom()),
)

defineExpose({ scrollToBottom })
</script>

<style scoped>
.ai-agent-messages {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}
.ai-agent-messages__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px 24px;
  display: grid;
  align-content: start;
  gap: 16px;
  background: var(--ai-agent-messages);
}
.ai-agent-messages__go-bottom {
  position: absolute;
  right: 20px;
  bottom: 16px;
  box-shadow: 0 6px 18px rgb(15 23 42 / 16%);
}
</style>
