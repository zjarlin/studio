<script setup lang="ts">
import { UiDialog, UiButton, UiForm, UiFormItem, UiInput, UiCheckbox } from '@zjarlin/ui-overlay'
import { settings } from '@zjarlin/config-center/host'
import { t } from '@zjarlin/i18n/host'
import { ref } from 'vue'
import LoginPresentation from './LoginPresentation.vue'

// 预览开关由宿主（设置抽屉）通过 v-model 驱动；弹窗本体归本包，
// 这样 ui-kit 的 SettingsDrawer 不必 import 功能包（避免 ui-kit ← login-ui 成环）。
// 配置统一读 settings.login，与设置面板、登录页同源，不额外接 props。
const visible = defineModel<boolean>({ default: false })
/** 预览里的多租户开关可切换，用来核对租户编号输入项的显示效果。 */
const previewMultiTenant = ref(false)
</script>

<template>
    <UiDialog v-model="visible" :title="t('login.preview')" width="min(1180px, 96vw)" top="3vh" append-to-body
        class="login-preview-dialog" destroy-on-close>
        <p class="login-preview-hint">{{ t('login.previewHint') }}</p>
        <div class="login-preview-surface">
            <LoginPresentation embedded :configuration="settings.login">
                <UiForm label-position="top" @submit.prevent>
                    <UiFormItem :label="t('account.username')">
                        <UiInput :placeholder="t('login.previewUsername')" :aria-label="t('account.username')"
                            size="large" disabled />
                    </UiFormItem>
                    <UiFormItem :label="t('account.password')">
                        <UiInput :placeholder="t('login.previewPassword')" :aria-label="t('account.password')"
                            type="password" size="large" disabled />
                    </UiFormItem>
                    <UiCheckbox v-if="settings.login.showTenant" v-model="previewMultiTenant"
                        class="login-preview-remember">{{ t('account.multiTenant') }}</UiCheckbox>
                    <UiFormItem v-if="settings.login.showTenant && previewMultiTenant" :label="t('account.tenantId')" required>
                        <UiInput :placeholder="t('login.previewTenant')" :aria-label="t('account.tenantId')"
                            size="large" disabled />
                    </UiFormItem>
                    <UiCheckbox v-if="settings.login.rememberAccount" class="login-preview-remember">{{
                        t('login.previewRemember')
                        }}</UiCheckbox>
                    <UiButton type="primary" size="large" class="login-preview-submit" disabled>{{
                        t('account.login')
                        }}</UiButton>
                </UiForm>
            </LoginPresentation>
        </div>
    </UiDialog>
</template>

<style scoped>
.login-preview-hint {
    margin-bottom: 14px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.login-preview-surface {
    overflow: hidden;
    border: 1px solid var(--panel-border-color);
    border-radius: 16px;
}

.login-preview-remember {
    margin-bottom: 18px;
}

.login-preview-submit {
    display: block;
    width: 100%;
}
</style>
