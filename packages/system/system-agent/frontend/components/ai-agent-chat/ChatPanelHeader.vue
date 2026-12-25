<template>
  <header class="ai-agent-header" :class="{ 'is-screen': appearance === 'screen' }">
    <div class="ai-agent-header__brand">
      <span class="ai-agent-header__mark">
        <img :src="assistantAvatar" alt="" />
      </span>
      <div class="ai-agent-header__identity">
        <div class="ai-agent-header__title">{{ assistantName }}</div>
        <div class="ai-agent-header__subtitle">
          <span class="ai-agent-header__status-dot"></span>
          <span>专属 AI 智能助手</span>
        </div>
      </div>
    </div>
    <div class="ai-agent-header__actions">
      <UiTooltip v-if="showSettings" content="接口设置" placement="bottom">
        <UiButton link circle aria-label="接口设置" @click="emit('settings')">
          <span aria-hidden="true">⚙</span>
        </UiButton>
      </UiTooltip>
      <UiTooltip content="关闭" placement="bottom">
        <UiButton link circle aria-label="关闭助手" @click="emit('close')">
          <span aria-hidden="true">✕</span>
        </UiButton>
      </UiTooltip>
    </div>
  </header>
</template>

<script setup lang="ts">
import { UiTooltip, UiButton } from '@zjarlin/ui-overlay'
defineProps<{
  assistantName: string
  assistantAvatar: string
  appearance: 'admin' | 'screen'
  showSettings?: boolean
}>()
const emit = defineEmits<{ close: []; settings: [] }>()
</script>

<style scoped>
.ai-agent-header {
  flex: none;
  min-height: 70px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px 10px 18px;
  border-bottom: 1px solid var(--ai-agent-border);
  background: var(--ai-agent-panel);
}
.ai-agent-header.is-screen {
  background: #05152ef5;
}
.ai-agent-header__brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}
.ai-agent-header__mark {
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  display: inline-flex;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 78%);
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 8px 18px rgb(22 119 255 / 22%);
}
.ai-agent-header.is-screen .ai-agent-header__mark {
  background: linear-gradient(145deg, #168be8, #15b7d1);
  border-color: #91e8ff94;
  box-shadow: 0 0 18px #28d9ee3d, inset 0 0 0 1px rgb(255 255 255 / 12%);
}
.ai-agent-header__mark img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ai-agent-header__title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.25;
}
.ai-agent-header__subtitle {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--ai-agent-muted);
}
.ai-agent-header__status-dot {
  width: 7px;
  height: 7px;
  border: 2px solid #dff5ea;
  border-radius: 50%;
  background: #22a06b;
  box-sizing: content-box;
}
.ai-agent-header__actions {
  display: flex;
  gap: 4px;
}
.ai-agent-header__actions :deep(.el-button) {
  width: 34px;
  height: 34px;
  color: var(--ai-agent-muted);
  font-size: 16px;
}
</style>
