<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { appConfig, settings } from '@zjarlin/config-center/host'
import { t } from '@zjarlin/i18n/messages'
import AppIcon from './AppIcon.vue'
import { LogoFileError, logoFileAccept, readLogoFile } from '@zjarlin/ui-foundation/file/logoFile'
import { onBeforeUnmount, ref } from 'vue'

const emit = defineEmits<{ loading: [value: boolean] }>()
const fileInput = ref<HTMLInputElement>()
const loading = ref(false)
const errorMessage = ref('')
let active = true

onBeforeUnmount(() => {
    active = false
})

const selectLogo = async (event: Event) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) {
        return
    }
    loading.value = true
    emit('loading', true)
    errorMessage.value = ''
    try {
        const logo = await readLogoFile(file)
        if (active) {
            settings.logo = logo
        }
    } catch (error) {
        console.warn('无法读取应用图标，保留当前图标。', error)
        const messageKey = error instanceof LogoFileError ? error.messageKey : 'settings.logoReadFailed'
        errorMessage.value = t(messageKey)
    } finally {
        input.value = ''
        loading.value = false
        emit('loading', false)
    }
}

const resetLogo = () => {
    settings.logo = appConfig.logo
    errorMessage.value = ''
}
</script>

<template>
    <div class="logo-picker" :aria-busy="loading">
        <div class="logo-picker-controls">
            <div class="logo-preview">
                <AppIcon :alt="t('settings.logoPreview')" />
            </div>
            <div class="logo-picker-actions">
                <input ref="fileInput" type="file" :accept="logoFileAccept" :aria-label="t('settings.chooseLogo')"
                    :disabled="loading" hidden @change="selectLogo" />
                <UiButton :icon="'ep:upload'" :loading="loading" @click="fileInput?.click()">
                    {{ t(loading ? 'settings.logoLoading' : 'settings.chooseLogo') }}
                </UiButton>
                <UiButton text :disabled="loading" @click="resetLogo">
                    {{ t('settings.resetLogo') }}
                </UiButton>
            </div>
        </div>
        <p v-if="errorMessage" class="settings-error" role="alert">{{ errorMessage }}</p>
    </div>
</template>

<style scoped>
.logo-picker {
    width: 100%;
}

.logo-picker-controls {
    display: flex;
    align-items: center;
    gap: 12px;
}

.logo-preview {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    flex-shrink: 0;
    border: 1px solid var(--panel-border-color);
    border-radius: 8px;
    background: var(--el-fill-color-light);
}

.logo-preview :deep(img),
.logo-preview :deep(.el-icon) {
    width: 34px;
    height: 34px;
    object-fit: contain;
    border-radius: 8px;
}

.logo-picker-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}

.logo-picker-actions .el-button+.el-button {
    margin-left: 0;
}
</style>
