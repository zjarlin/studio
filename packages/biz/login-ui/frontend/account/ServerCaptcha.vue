<script setup lang="ts">
import { UiDialog, UiButton } from '@zjarlin/ui-overlay'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ServerCaptchaService, type CaptchaType } from '@zjarlin/captcha/shared'
import CaptchaChallenge from './CaptchaChallenge.vue'
import { parseCaptchaConfig } from './captcha.mjs'

const emit = defineEmits<{ verified: [proof: string]; cancel: [] }>()
const type = ref<CaptchaType>()
const failed = ref(false)
const controller = new AbortController()
const captchaPort = useService(ServerCaptchaService)

async function load() {
    failed.value = false
    try {
        const config = parseCaptchaConfig(await captchaPort.config(controller.signal))
        if (!config.enabled) {
            failed.value = true
            return
        }
        type.value = config.type
    } catch {
        failed.value = !controller.signal.aborted
    }
}
onMounted(load)
onBeforeUnmount(() => controller.abort())
</script>

<template>
    <CaptchaChallenge v-if="type" :type="type" @verified="emit('verified', $event)" @cancel="emit('cancel')" />
    <UiDialog v-else :model-value="true" :title="t('account.serverCaptchaTitle')"
        width="min(390px, calc(100vw - 32px))" align-center append-to-body @update:model-value="emit('cancel')">
        <p :role="failed ? 'alert' : 'status'">{{ t(failed ? 'account.captchaConfigFailed' :
            'account.captchaLoadingConfig') }}</p>
        <template #footer>
            <UiButton @click="emit('cancel')">{{ t('account.captchaCancel') }}</UiButton>
            <UiButton v-if="failed" @click="load">{{ t('account.retry') }}</UiButton>
        </template>
    </UiDialog>
</template>
