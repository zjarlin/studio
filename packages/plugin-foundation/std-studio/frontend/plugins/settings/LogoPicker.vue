<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { service } from '../../kernel/registry'
import AppMark from '../../AppMark.vue'
import type { Settings } from './index'
import { DEFAULT_LOGO } from './brand'
import { LogoFileError, logoFileAccept, readLogoFile } from './logoFile'
import { ref } from 'vue'

const settings = service<Settings>('std:settings')
const fileInput = ref<HTMLInputElement>()
const loading = ref(false)
const errorMessage = ref('')

const selectLogo = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  loading.value = true
  errorMessage.value = ''
  try {
    settings.logo = await readLogoFile(file)
  } catch (error) {
    errorMessage.value = error instanceof LogoFileError ? error.message : '无法读取图标文件'
  } finally {
    input.value = ''
    loading.value = false
  }
}

const resetLogo = () => {
  settings.logo = DEFAULT_LOGO
  errorMessage.value = ''
}
</script>

<template>
  <div class="logo-picker" :aria-busy="loading">
    <div class="logo-picker-controls">
      <div class="logo-picker-preview">
        <AppMark :logo="settings.logo" style="--app-mark-size: 48px" />
      </div>
      <div class="logo-picker-actions">
        <input
          ref="fileInput"
          type="file"
          :accept="logoFileAccept"
          aria-label="选择应用图标"
          :disabled="loading"
          hidden
          @change="selectLogo"
        />
        <UiButton :icon="'ep:upload'" :loading="loading" @click="fileInput?.click()">
          {{ loading ? '读取中…' : '选择本机图片' }}
        </UiButton>
        <UiButton text :disabled="loading" @click="resetLogo">恢复默认图标</UiButton>
      </div>
    </div>
    <p class="logo-picker-hint">支持 SVG、PNG、JPEG、WebP、ICO，大小不超过 1 MB。</p>
    <p v-if="errorMessage" class="logo-picker-error" role="alert">{{ errorMessage }}</p>
  </div>
</template>

<style scoped>
.logo-picker {
  width: 100%;
}
.logo-picker-controls {
  display: flex;
  align-items: center;
  gap: 14px;
}
.logo-picker-preview {
  display: grid;
  place-items: center;
  width: 72px;
  height: 72px;
  flex-shrink: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  background: var(--el-fill-color-light);
}
.logo-picker-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.logo-picker-actions .el-button + .el-button {
  margin-left: 0;
}
.logo-picker-hint {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.logo-picker-error {
  margin: 6px 0 0;
  color: var(--el-color-danger);
  font-size: 12px;
}
</style>
