<script setup lang="ts">
import { settings } from '@zjarlin/config-center/host'
import { t } from '@zjarlin/i18n/host'
import LoginPresentation from './LoginPresentation.vue'

// 预览开关由宿主（设置抽屉）通过 v-model 驱动；弹窗本体归本包，
// 这样 ui-kit 的 SettingsDrawer 不必 import 功能包（避免 ui-kit ← login-ui 成环）。
// 配置统一读 settings.login，与设置面板、登录页同源，不额外接 props。
const visible = defineModel<boolean>({ default: false })
</script>

<template>
    <ElDialog v-model="visible" :title="t('login.preview')" width="min(1180px, 96vw)" top="3vh" append-to-body
        class="login-preview-dialog" destroy-on-close>
        <p class="login-preview-hint">{{ t('login.previewHint') }}</p>
        <div class="login-preview-surface">
            <LoginPresentation embedded :configuration="settings.login">
                <ElForm label-position="top" disabled @submit.prevent>
                    <ElFormItem :label="t('account.username')">
                        <ElInput :placeholder="t('login.previewUsername')" :aria-label="t('account.username')"
                            size="large" />
                    </ElFormItem>
                    <ElFormItem :label="t('account.password')">
                        <ElInput :placeholder="t('login.previewPassword')" :aria-label="t('account.password')"
                            type="password" size="large" />
                    </ElFormItem>
                    <ElFormItem v-if="settings.login.showTenant" :label="t('account.tenantId')">
                        <ElInput :placeholder="t('login.previewTenant')" :aria-label="t('account.tenantId')"
                            size="large" />
                    </ElFormItem>
                    <ElCheckbox v-if="settings.login.rememberAccount" class="login-preview-remember">{{
                        t('login.previewRemember')
                        }}</ElCheckbox>
                    <ElButton type="primary" size="large" class="login-preview-submit">{{
                        t('account.login')
                        }}</ElButton>
                </ElForm>
            </LoginPresentation>
        </div>
    </ElDialog>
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
