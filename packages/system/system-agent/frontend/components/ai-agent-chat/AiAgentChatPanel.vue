<template>
  <Teleport to="body">
    <div v-if="open" class="ai-agent-chat" :class="{ 'is-screen-theme': appearance === 'screen' }" @click.self="close">
      <section class="ai-agent-chat__panel" role="dialog" aria-modal="true" :aria-label="assistantName">
        <ChatPanelHeader
          :assistant-name="assistantName"
          :assistant-avatar="assistantAvatar"
          :appearance="appearance"
          :show-settings="chat.isDirect"
          @settings="settingsOpen = true"
          @close="close"
        />

        <div class="ai-agent-chat__body">
          <ChatHistorySidebar
            class="ai-agent-chat__sidebar"
            :conversations="chat.conversations.value"
            :active-conversation-id="chat.activeConversationId.value"
            :loading="chat.conversationLoading.value"
            :deleting-id="chat.deletingConversationId.value"
            :streaming="chat.streaming.value"
            :format-title="chat.formatConversationTitle"
            :format-time="chat.formatConversationTime"
            @select="chat.selectConversation"
            @delete="chat.deleteConversation"
            @new="chat.startNewConversation"
            @load-more="chat.loadConversationPage(false)"
          />

          <main class="ai-agent-chat__main">
            <ChatMessageList
              ref="messageListRef"
              :messages="chat.messages.value"
              :assistant-name="assistantName"
              :assistant-avatar="assistantAvatar"
              :user-avatar="userAvatar"
              :scene-name="chat.formatSceneName"
              @confirm="chat.confirmWriteOperation"
            />
            <ChatComposer
              :prompt="chat.prompt.value"
              :attachments="chat.composerAttachments.value"
              :prompt-queue="chat.promptQueue.value"
              :streaming="chat.streaming.value"
              :can-send="chat.canSend.value"
              :selected-model="chat.selectedModel.value"
              :model-options="chat.modelOptions.value"
              :model-loading="chat.modelLoading.value"
              :thinking-intensity-options="chat.thinkingIntensityOptions.value"
              :selected-thinking-intensity="chat.selectedThinkingIntensity.value"
              :knowledge-mode="chat.knowledgeMode.value"
              :attachment-accept="chat.attachmentAccept"
              :queue-status-text="chat.queueStatusText.value"
              :context-window-label="chat.contextWindowLabel.value"
              :context-window-title="chat.contextWindowTitle.value"
              :show-knowledge="!chat.isDirect"
              :model-editable="chat.isDirect"
              :config-hint="configHint"
              @update:prompt="(value) => (chat.prompt.value = value)"
              @update:thinking-intensity="(value) => (chat.selectedThinkingIntensity.value = value)"
              @send="chat.enqueuePrompt()"
              @stop="chat.stopGeneration()"
              @add-files="chat.addFiles"
              @remove-attachment="chat.removeAttachment"
              @retry-attachment="chat.retryAttachment"
              @remove-queued="chat.removeQueuedPrompt"
              @select-model="chat.handleModelCommand"
              @toggle-knowledge="chat.knowledgeMode.value = !chat.knowledgeMode.value"
            />
          </main>
        </div>
      </section>

      <ChatSettingsDialog
        v-model="settingsOpen"
        :settings="chat.settings"
        @save="chat.applySettings"
      />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ChatComposer from './ChatComposer.vue'
import ChatHistorySidebar from './ChatHistorySidebar.vue'
import ChatMessageList from './ChatMessageList.vue'
import ChatPanelHeader from './ChatPanelHeader.vue'
import ChatSettingsDialog from './ChatSettingsDialog.vue'
import { useAiAgentChat } from './useAiAgentChat'

const props = withDefaults(
  defineProps<{
    open: boolean
    assistantName?: string
    assistantAvatar?: string
    userAvatar?: string
    appearance?: 'admin' | 'screen'
    scene?: string
    pageContext?: Record<string, unknown>
    maxAttachmentCount?: number
    maxAttachmentSize?: number
    maxAttachmentTotalSize?: number
    attachmentAccept?: string
    basePath?: string
    uploadUrl?: string
    transport?: 'backend' | 'responses'
    baseUrl?: string
    apiKey?: string
    defaultModel?: string
    storageKey?: string
  }>(),
  {
    assistantName: 'AI 助手',
    assistantAvatar: '',
    userAvatar: '',
    appearance: 'admin',
    scene: 'global.ai-agent',
    pageContext: undefined,
    maxAttachmentCount: 5,
    maxAttachmentSize: 10 * 1024 * 1024,
    maxAttachmentTotalSize: 20 * 1024 * 1024,
    attachmentAccept: '',
    basePath: '/ai/agent',
    uploadUrl: '/infra/file/upload',
    transport: 'responses',
    baseUrl: '',
    apiKey: '',
    defaultModel: '',
    storageKey: 'ai-agent-chat',
  },
)

const emit = defineEmits<{ 'update:open': [value: boolean] }>()
const settingsOpen = ref(false)
const messageListRef = ref<InstanceType<typeof ChatMessageList>>()
const defaultAvatar = new URL('./assets/assistant-avatar.png', import.meta.url).href
const assistantAvatar = props.assistantAvatar || defaultAvatar
const chat = useAiAgentChat({
  assistantName: props.assistantName,
  appearance: props.appearance,
  scene: props.scene,
  pageContext: props.pageContext,
  maxAttachmentCount: props.maxAttachmentCount,
  maxAttachmentSize: props.maxAttachmentSize,
  maxAttachmentTotalSize: props.maxAttachmentTotalSize,
  attachmentAccept: props.attachmentAccept,
  basePath: props.basePath,
  uploadUrl: props.uploadUrl,
  transport: props.transport,
  baseUrl: props.baseUrl,
  apiKey: props.apiKey,
  defaultModel: props.defaultModel,
  storageKey: props.storageKey,
})
const configHint = computed(() =>
  chat.isDirect && !chat.endpointConfigured.value
    ? '点右上角 ⚙ 填写 Base URL、API Key 与模型后即可直连对话'
    : '',
)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    chat.initialize()
    if (chat.isDirect && !chat.endpointConfigured.value) settingsOpen.value = true
  },
  { immediate: true },
)

watch(
  () => chat.messages.value.map((item) => `${item.id}:${item.content.length}`).join('|'),
  () => messageListRef.value?.scrollToBottom(),
)

const close = (): void => emit('update:open', false)
const handleKeydown = (event: KeyboardEvent): void => {
  if (event.key === 'Escape' && props.open) close()
}
onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))</script>

<style scoped>
.ai-agent-chat {
  --ai-agent-accent: #1677ff;
  --ai-agent-accent-strong: #0f5fc6;
  --ai-agent-accent-soft: #eaf4ff;
  --ai-agent-panel: #fff;
  --ai-agent-surface: #f6f8fb;
  --ai-agent-surface-raised: #fff;
  --ai-agent-border: #e4e9f0;
  --ai-agent-text: #182230;
  --ai-agent-muted: #6b778c;
  --ai-agent-messages: #fbfcfe;
  --ai-agent-active-border: #c9ddf8;
  --ai-agent-composer-border: #cfd8e5;
  position: fixed;
  inset: 0;
  /* 低于 Element Plus 弹层基线（2000），确认框/消息才会稳定盖在面板之上。 */
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(9 24 50 / 28%);
  backdrop-filter: blur(3px);
}
.ai-agent-chat.is-screen-theme {
  --ai-agent-accent: #269dff;
  --ai-agent-accent-strong: #0786e8;
  --ai-agent-accent-soft: #269dff24;
  --ai-agent-panel: #061934;
  --ai-agent-surface: #05152e;
  --ai-agent-surface-raised: #0a2548;
  --ai-agent-border: #3ea0ea52;
  --ai-agent-text: #edf8ff;
  --ai-agent-muted: #8eb8d9;
  --ai-agent-messages: #061a37;
  --ai-agent-active-border: #28d9ee85;
  --ai-agent-composer-border: #3aa6f48a;
  background: rgb(1 7 24 / 58%);
}
.ai-agent-chat.is-screen-theme .ai-agent-chat__panel {
  background: linear-gradient(#071d40 0%, #04142d 100%);
  border-color: #28d9ee7a;
  box-shadow: inset 0 0 0 1px #269dff2e, 0 0 32px #1286e12e, 0 30px 80px #00051494;
}
.ai-agent-chat__panel {
  width: min(1080px, calc(100vw - 48px));
  height: min(800px, calc(100vh - 48px));
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 72%);
  border-radius: 14px;
  background: var(--ai-agent-panel);
  color: var(--ai-agent-text);
  box-shadow: 0 28px 80px rgb(9 24 50 / 24%), 0 2px 8px rgb(9 24 50 / 10%);
}
.ai-agent-chat__body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
}
.ai-agent-chat__main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
@media (max-width: 860px) {
  .ai-agent-chat {
    padding: 0;
  }
  .ai-agent-chat__panel {
    width: 100vw;
    height: 100vh;
    border: 0;
    border-radius: 0;
  }
  .ai-agent-chat__sidebar {
    display: none;
  }
}
</style>
