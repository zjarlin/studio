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
  <div class="w-full" :aria-busy="loading">
    <div class="flex items-center gap-14px">
      <div class="grid place-items-center w-72px h-72px flex-shrink-0 border-1px border-solid border-[var(--el-border-color-lighter)] rounded-12px bg-[var(--el-fill-color-light)]">
        <AppMark :logo="settings.logo" style="--app-mark-size: 48px" />
      </div>
      <div class="flex flex-col items-start gap-2px [&_.bui-button+.bui-button]:ml-0 [&_.el-button+.el-button]:ml-0">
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
    <p class="mt-8px mx-0 mb-0 text-[var(--el-text-color-secondary)] text-12px leading-[1.6]">支持 SVG、PNG、JPEG、WebP、ICO，大小不超过 1 MB。</p>
    <p v-if="errorMessage" class="mt-6px mx-0 mb-0 text-[var(--el-color-danger)] text-12px" role="alert">{{ errorMessage }}</p>
  </div>
</template>
