<script setup lang="ts">
import { UiForm, UiButton, UiRadioGroup, UiRadioButton, UiDivider, UiColorPicker, UiFormItem, UiSlider, UiSwitch, UiInput } from '@zjarlin/ui-overlay'
import { appConfig, resolveAssetUrl, settings } from '@zjarlin/config-center/host'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { normalizeLoginConfiguration } from '@zjarlin/config-center'
import { exportLoginConfiguration, LoginExportError } from './export.mjs'
import { t } from '@zjarlin/i18n/host'
import Tooltip from '@zjarlin/ui-overlay/tooltip'
import ImagePicker from './ImagePicker.vue'

withDefaults(defineProps<{ previewAvailable?: boolean }>(), { previewAvailable: true })
const emit = defineEmits<{ preview: []; loading: [value: boolean] }>()
const imageLoading = reactive({ background: false, hero: false })
const exporting = ref(false)
const exportError = ref('')
let exportController: AbortController | undefined
let mounted = true
const loading = computed(() => imageLoading.background || imageLoading.hero || exporting.value)
const colors = ['#0b1730', '#163c54', '#253449', '#e7edf7', '#edf5f1', '#ffffff']
const displayOptions = [
    'showBrand',
    'showTenant',
    'rememberAccount',
    'showThemeToggle',
    'showFooter'
] as const

watch(loading, (value) => emit('loading', value))
onBeforeUnmount(() => {
    mounted = false
    exportController?.abort()
    emit('loading', false)
})

const resetLogin = () => {
    settings.login = normalizeLoginConfiguration(appConfig.login)
}

const exportLogin = async () => {
    if (loading.value) return
    exporting.value = true
    exportError.value = ''
    const controller = new AbortController()
    exportController = controller
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    try {
        // 本地图片随展示配置内嵌导出，不读取账号、密码或验证码状态。
        const configuration = await exportLoginConfiguration(settings.login, {
            pageUrl: window.location.href,
            resolveAssetUrl,
            signal: controller.signal
        })
        if (!mounted) return
        controller.signal.throwIfAborted()
        const content = `${JSON.stringify(configuration, null, 2)}\n`
        const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url
        link.download = `${appConfig.appId}-login.json`
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
        controller.abort()
        if (mounted) {
            const field = error instanceof LoginExportError ? t(`login.${error.field}`) : ''
            exportError.value = `${field ? `${field}：` : ''}${t('login.exportFailed')}`
        }
    } finally {
        window.clearTimeout(timeout)
        exporting.value = false
        exportController = undefined
    }
}
</script>

<template>
    <div class="login-settings">
        <UiForm label-position="top" class="settings-form">
            <div class="settings-row">
                <h3>{{ t('login.layout') }}</h3>
                <UiButton v-if="previewAvailable" :icon="'ep:view'" text type="primary" @click="emit('preview')">
                    {{ t('login.preview') }}
                </UiButton>
            </div>
            <div class="settings-row">
                <UiRadioGroup v-model="settings.login.layout" :aria-label="t('login.layout')">
                    <UiRadioButton value="split">{{ t('login.split') }}</UiRadioButton>
                    <UiRadioButton value="centered">{{ t('login.centered') }}</UiRadioButton>
                </UiRadioGroup>
            </div>
            <div v-if="settings.login.layout === 'split'" class="settings-row">
                <span>{{ t('login.panelPosition') }}</span>
                <UiRadioGroup v-model="settings.login.panelPosition" :aria-label="t('login.panelPosition')">
                    <UiRadioButton value="left">{{ t('login.left') }}</UiRadioButton>
                    <UiRadioButton value="right">{{ t('login.right') }}</UiRadioButton>
                </UiRadioGroup>
            </div>
            <UiDivider />
            <h3>{{ t('login.background') }}</h3>
            <div class="settings-row">
                <span>{{ t('login.backgroundType') }}</span>
                <UiRadioGroup v-model="settings.login.backgroundType" :aria-label="t('login.backgroundType')">
                    <UiRadioButton value="gradient">{{ t('login.gradient') }}</UiRadioButton>
                    <UiRadioButton value="solid">{{ t('login.solid') }}</UiRadioButton>
                    <UiRadioButton value="image">{{ t('login.image') }}</UiRadioButton>
                </UiRadioGroup>
            </div>
            <div class="settings-row">
                <span>{{ t('login.backgroundColor') }}</span>
                <UiColorPicker :model-value="settings.login.backgroundColor" :predefine="colors"
                    :aria-label="t('login.backgroundColor')" @update:model-value="
                        settings.login.backgroundColor = $event || appConfig.login.backgroundColor
                        " />
            </div>
            <template v-if="settings.login.backgroundType === 'image'">
                <UiFormItem class="mt-3">
                    <template #label>
                        <Tooltip :title="t('login.backgroundImage')" :message="t('login.imageHint')" />
                    </template>
                    <ImagePicker v-model="settings.login.backgroundImage" :label="t('login.backgroundImage')"
                        @loading="imageLoading.background = $event" />
                </UiFormItem>
                <UiFormItem :label="t('login.backgroundOverlay')">
                    <UiSlider v-model="settings.login.backgroundOverlay" :min="0" :max="1" :step="0.05"
                        :format-tooltip="(value: number) => `${Math.round(value * 100)}%`"
                        :aria-label="t('login.backgroundOverlay')" />
                </UiFormItem>
            </template>
            <UiDivider />
            <div class="settings-row">
                <h3>{{ t('login.hero') }}</h3>
                <UiSwitch v-model="settings.login.showHero" :aria-label="t('login.showHero')" />
            </div>
            <template v-if="settings.login.showHero">
                <UiFormItem :label="t('login.heroTitle')">
                    <UiInput v-model="settings.login.heroTitle" maxlength="120" />
                </UiFormItem>
                <UiFormItem :label="t('login.heroDescription')">
                    <UiInput v-model="settings.login.heroDescription" type="textarea" :rows="2" maxlength="400" />
                </UiFormItem>
                <UiFormItem>
                    <template #label>
                        <Tooltip :title="t('login.heroImage')" :message="t('login.imageHint')" />
                    </template>
                    <ImagePicker v-model="settings.login.heroImage" :label="t('login.heroImage')"
                        @loading="imageLoading.hero = $event" />
                </UiFormItem>
            </template>
            <UiDivider />
            <h3>{{ t('login.form') }}</h3>
            <UiFormItem :label="t('login.formTitle')">
                <UiInput v-model="settings.login.formTitle" maxlength="80" />
            </UiFormItem>
            <UiFormItem :label="t('login.formDescription')">
                <UiInput v-model="settings.login.formDescription" type="textarea" :rows="2" maxlength="200" />
            </UiFormItem>
            <UiDivider />
            <h3>{{ t('login.components') }}</h3>
            <div v-for="entry in displayOptions" :key="entry" class="settings-row">
                <span>{{ t(`login.${entry}`) }}</span>
                <UiSwitch v-model="settings.login[entry]" :aria-label="t(`login.${entry}`)" />
            </div>
            <UiFormItem v-if="settings.login.showFooter" :label="t('login.footer')">
                <UiInput v-model="settings.login.footer" type="textarea" :rows="2" maxlength="200" />
            </UiFormItem>
        </UiForm>
        <UiDivider />
        <div class="login-settings-actions">
            <UiButton :icon="'ep:download'" :loading="exporting" :disabled="loading" @click="exportLogin">{{
                t('login.export')
                }}</UiButton>
            <UiButton :disabled="loading" @click="resetLogin">{{ t('login.reset') }}</UiButton>
        </div>
        <p v-if="exportError" class="settings-error" role="alert">{{ exportError }}</p>
    </div>
</template>

<style scoped>
.login-settings-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.login-settings-actions .el-button+.el-button {
    margin-left: 0;
}
</style>
