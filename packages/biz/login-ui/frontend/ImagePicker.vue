<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { resolveAssetUrl } from '@zjarlin/config-center/host'
import { LogoFileError, logoFileAccept, readLogoFile } from '@zjarlin/ui-foundation/file/logoFile'
import { t } from '@zjarlin/i18n/host'
import { onBeforeUnmount, ref } from 'vue'

const value = defineModel<string>({ default: '' })
defineProps<{ label: string }>()
const emit = defineEmits<{ loading: [value: boolean] }>()
const input = ref<HTMLInputElement>()
const loading = ref(false)
const errorMessage = ref('')
let generation = 0

onBeforeUnmount(() => {
    generation += 1
    emit('loading', false)
})

const selectImage = async (event: Event) => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) {
        return
    }
    const request = ++generation
    loading.value = true
    emit('loading', true)
    errorMessage.value = ''
    try {
        const image = await readLogoFile(file)
        if (generation === request) {
            value.value = image
        }
    } catch (error) {
        if (generation === request) {
            const key = error instanceof LogoFileError ? error.messageKey : 'login.imageReadFailed'
            const messageKey = key === 'settings.logoDecodeFailed' ? 'login.imageDecodeFailed' : key
            errorMessage.value = t(
                messageKey === 'settings.logoReadFailed' ? 'login.imageReadFailed' : messageKey
            )
        }
    } finally {
        target.value = ''
        if (generation === request) {
            loading.value = false
            emit('loading', false)
        }
    }
}

const removeImage = () => {
    generation += 1
    value.value = ''
    errorMessage.value = ''
    loading.value = false
    emit('loading', false)
}
</script>

<template>
    <div class="login-image-picker w-full" :aria-busy="loading">
        <div class="login-image-actions flex flex-wrap items-center gap-2">
            <img v-if="value" class="h-[52px] w-[84px] rounded-[6px] bg-fill object-contain"
                :src="resolveAssetUrl(value)" :alt="label" />
            <input ref="input" type="file" :accept="logoFileAccept" :aria-label="label" hidden :disabled="loading"
                @change="selectImage" />
            <UiButton :icon="'ep:upload'" :loading="loading" @click="input?.click()">{{
                t('login.chooseImage')
                }}</UiButton>
            <UiButton v-if="value || loading" text @click="removeImage">{{
                t('login.removeImage')
                }}</UiButton>
        </div>
        <p v-if="errorMessage" class="settings-error" role="alert">{{ errorMessage }}</p>
    </div>
</template>

<style scoped>
.login-image-actions .el-button+.el-button {
    margin-left: 0;
}
</style>
