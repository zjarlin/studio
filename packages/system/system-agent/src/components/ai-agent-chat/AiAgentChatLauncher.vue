<template>
  <span class="ai-agent-launcher" :class="{ 'is-floating': floating }">
    <button
      type="button"
      class="ai-agent-launcher__button"
      :class="[`is-${appearance}`, { 'is-active': open }]"
      :style="{ '--ai-agent-launcher-color': color }"
      :aria-label="`打开${assistantName}`"
      :title="`打开${assistantName}`"
      @click="toggle"
    >
      <span class="ai-agent-launcher__halo"></span>
      <span class="ai-agent-launcher__icon">
        <img :src="resolvedAvatar" alt="" />
      </span>
      <span v-if="appearance === 'screen'" class="ai-agent-launcher__label">{{ assistantName }}</span>
    </button>

    <AiAgentChatPanel
      v-model:open="open"
      :assistant-name="assistantName"
      :assistant-avatar="resolvedAvatar"
      :user-avatar="userAvatar"
      :appearance="appearance"
      :scene="scene"
      :page-context="pageContext"
      :max-attachment-count="maxAttachmentCount"
      :max-attachment-size="maxAttachmentSize"
      :max-attachment-total-size="maxAttachmentTotalSize"
      :attachment-accept="attachmentAccept"
      :base-path="basePath"
      :upload-url="uploadUrl"
      :transport="transport"
      :base-url="baseUrl"
      :api-key="apiKey"
      :default-model="defaultModel"
      :storage-key="storageKey"
    />
  </span>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AiAgentChatPanel from './AiAgentChatPanel.vue'

const props = withDefaults(
  defineProps<{
    assistantName?: string
    assistantAvatar?: string
    userAvatar?: string
    appearance?: 'admin' | 'screen'
    color?: string
    floating?: boolean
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
    color: '#fff',
    floating: false,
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

const open = ref(false)
const defaultAvatar = new URL('./assets/assistant-avatar.png', import.meta.url).href
const resolvedAvatar = props.assistantAvatar || defaultAvatar

const toggle = (): void => {
  open.value = !open.value
}
</script>

<style scoped>
.ai-agent-launcher {
  display: inline-flex;
}
.ai-agent-launcher.is-floating {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 1900;
}
.ai-agent-launcher__button {
  position: relative;
  width: 38px;
  height: 38px;
  margin: 0 2px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: var(--ai-agent-launcher-color);
  cursor: pointer;
  outline: none;
  isolation: isolate;
}
.ai-agent-launcher__halo {
  position: absolute;
  inset: 4px;
  z-index: -1;
  border-radius: 10px;
  background:
    radial-gradient(circle at 32% 26%, rgb(255 255 255 / 88%), transparent 18%),
    linear-gradient(135deg, #1677ff 0%, #0f6fd8 52%, #19a7b8 100%);
  box-shadow: 0 8px 18px rgb(37 99 235 / 34%), inset 0 0 0 1px rgb(255 255 255 / 48%);
  transition: transform 0.18s, box-shadow 0.18s, filter 0.18s;
}
.ai-agent-launcher__icon {
  width: 30px;
  height: 30px;
  display: inline-flex;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 82%);
  border-radius: 50%;
  background: #fff;
  filter: drop-shadow(0 2px 5px rgb(15 23 42 / 24%));
  transition: transform 0.18s;
}
.ai-agent-launcher__icon img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ai-agent-launcher__button:hover .ai-agent-launcher__halo,
.ai-agent-launcher__button.is-active .ai-agent-launcher__halo {
  transform: translateY(-1px) scale(1.05);
  filter: saturate(1.12);
  box-shadow: 0 10px 24px rgb(37 99 235 / 46%), inset 0 0 0 1px rgb(255 255 255 / 70%),
    0 0 18px rgb(34 211 238 / 36%);
}
.ai-agent-launcher__button:hover .ai-agent-launcher__icon,
.ai-agent-launcher__button.is-active .ai-agent-launcher__icon {
  transform: translateY(-1px);
}
.ai-agent-launcher__button.is-screen {
  width: auto;
  height: 34px;
  margin: 0 4px;
  padding: 0 10px 0 6px;
  gap: 6px;
  border: 1px solid rgb(125 211 252 / 48%);
  border-radius: 999px;
  background: rgb(12 28 82 / 42%);
  color: var(--ai-agent-launcher-color);
  backdrop-filter: blur(10px);
  box-shadow: 0 0 18px rgb(59 130 246 / 22%), inset 0 0 0 1px rgb(255 255 255 / 12%);
  transition: border-color 0.2s, box-shadow 0.2s, transform 0.2s, background 0.2s;
}
.ai-agent-launcher__button.is-screen .ai-agent-launcher__halo {
  top: 3px;
  bottom: 3px;
  left: 4px;
  right: auto;
  width: 28px;
  border-radius: 50%;
}
.ai-agent-launcher__button.is-screen .ai-agent-launcher__icon {
  width: 28px;
  height: 28px;
}
.ai-agent-launcher__label {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0;
  text-shadow: 0 0 10px rgb(56 189 248 / 70%);
}
.ai-agent-launcher__button.is-screen:hover,
.ai-agent-launcher__button.is-screen.is-active {
  transform: translateY(-1px);
  border-color: rgb(165 243 252 / 82%);
  background: rgb(14 45 112 / 62%);
  box-shadow: 0 0 24px rgb(59 130 246 / 42%), inset 0 0 0 1px rgb(255 255 255 / 18%);
}
</style>
