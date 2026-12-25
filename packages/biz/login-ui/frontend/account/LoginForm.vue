<script setup lang="ts">
import { UiAlert, UiForm, UiFormItem, UiInput, UiCheckbox, UiButton } from '@zjarlin/ui-overlay'
import { CaptchaService } from '@zjarlin/captcha/shared'
import { appConfig } from '@zjarlin/config-center/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { createConsoleLogger } from '@zjarlin/platform-logger/console'
import { safeRedirect } from '@zjarlin/system-auth/session'
import { defineAsyncComponent, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { login } from '@zjarlin/system-auth/account'
const ServerCaptcha = defineAsyncComponent(() => import('./ServerCaptcha.vue'))
const captcha = useService(CaptchaService, { optional: true })

const props = withDefaults(defineProps<{
    showTenant?: boolean
    rememberAccount?: boolean
}>(), {
    showTenant: false,
    rememberAccount: true
})
const route = useRoute()
const router = useRouter()
// 登录页的日志出口：只有「记住账号」的两个本地存储失败分支会用到。
// 它们是降级而不是崩溃（表单照常可用），所以档位是 `warn`。
const logger = createConsoleLogger({ level: 'warn', prefix: 'account' })
const rememberedAccountKey = (): string => `${appConfig.appId}:remembered-account:v1`
const storageMessage = ref('')
const readUsername = () => {
    try {
        return props.rememberAccount ? localStorage.getItem(rememberedAccountKey()) || '' : ''
    } catch (error) {
        logger.warn('无法读取记住的账号', { error })
        storageMessage.value = t('account.rememberAccountFailed')
        return ''
    }
}
const rememberedUsername = readUsername()
const credentials = reactive({ username: rememberedUsername, password: '', tenantId: '' })
const remember = ref(Boolean(rememberedUsername))
/** 多租户登录是登录框里的可选项：勾选后才显示租户编号并按租户登录。 */
const multiTenant = ref(false)
const busy = ref(false)
const errorMessage = ref('')
const challenge = ref<'local' | 'server' | null>(null)
let serverRequiresProof = false
let mounted = true

const saveUsername = () => {
    try {
        if (props.rememberAccount && remember.value) {
            localStorage.setItem(rememberedAccountKey(), credentials.username.trim())
        } else {
            localStorage.removeItem(rememberedAccountKey())
        }
        storageMessage.value = ''
    } catch (error) {
        logger.warn('无法保存记住的账号', { error })
        storageMessage.value = t('account.rememberAccountFailed')
    }
}
watch(
    [() => props.rememberAccount, remember],
    ([enabled, checked]) => {
        if (!enabled || !checked) {
            saveUsername()
        }
    },
    { immediate: true }
)

const performLogin = async (captchaVerification?: string) => {
    if (busy.value || !mounted) {
        return
    }
    challenge.value = null
    busy.value = true
    errorMessage.value = ''
    try {
        await login({
            username: credentials.username.trim(),
            password: credentials.password,
            tenantId: props.showTenant && multiTenant.value ? credentials.tenantId.trim() : undefined,
            captchaVerification
        })
        saveUsername()
        if (mounted) {
            // 无目标地址时明确回应用入口；由 HomeEntry 等菜单装配后选择真实首页。
            await router.replace(safeRedirect(route.query.redirect, '/'))
        }
    } catch (error) {
        // 只在认证端明确要求自己的凭证时加载旧协议；本地交互不能签发它。
        if (mounted && Number((error as { code?: unknown })?.code) === 1_002_000_004) {
            serverRequiresProof = true
            challenge.value = 'server'
            return
        }
        errorMessage.value = error instanceof Error ? error.message : t('account.loginFailed')
    } finally {
        if (challenge.value !== 'server') {
            credentials.password = ''
        }
        busy.value = false
    }
}

const submit = () => {
    if (busy.value || challenge.value) {
        return
    }
    errorMessage.value = ''
    if (!credentials.username.trim() || !credentials.password) {
        errorMessage.value = t(
            !credentials.username.trim() ? 'account.usernameRequired' : 'account.passwordRequired'
        )
        return
    }
    if (props.showTenant && multiTenant.value && !credentials.tenantId.trim()) {
        errorMessage.value = t('account.tenantIdRequired')
        return
    }
    if (serverRequiresProof) {
        challenge.value = 'server'
    } else if (captcha) {
        challenge.value = 'local'
    } else {
        void performLogin()
    }
}

onBeforeUnmount(() => {
    mounted = false
    credentials.password = ''
})
</script>

<template>
    <div class="account-login-form">
        <UiAlert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon role="alert" />
        <UiAlert v-if="storageMessage" :title="storageMessage" type="warning" :closable="false" show-icon />
        <UiForm label-position="top" size="large" :disabled="busy || !!challenge" @submit.prevent="submit">
            <UiFormItem :label="t('account.username')" required>
                <UiInput v-model="credentials.username" :aria-label="t('account.username')" autocomplete="username"
                    autofocus />
            </UiFormItem>
            <UiFormItem :label="t('account.password')" required>
                <UiInput v-model="credentials.password" :aria-label="t('account.password')" type="password"
                    show-password autocomplete="current-password" />
            </UiFormItem>
            <UiCheckbox v-if="showTenant" v-model="multiTenant" size="default" class="multi-tenant-toggle">
                {{ t('account.multiTenant') }}
            </UiCheckbox>
            <UiFormItem v-if="showTenant && multiTenant" :label="t('account.tenantId')" required>
                <UiInput v-model="credentials.tenantId" :aria-label="t('account.tenantId')"
                    autocomplete="organization" />
            </UiFormItem>
            <UiCheckbox v-if="rememberAccount" v-model="remember" size="default" class="remember-account">
                {{ t('account.rememberAccount') }}
            </UiCheckbox>
            <UiButton class="login-submit" native-type="submit" type="primary" :disabled="!!challenge"
                :loading="busy">
                {{ t('account.login') }}
            </UiButton>
        </UiForm>
        <component :is="captcha.dialog" v-if="challenge === 'local' && captcha" @verified="performLogin()"
            @cancel="challenge = null" />
        <ServerCaptcha v-if="challenge === 'server'" @verified="performLogin" @cancel="challenge = null" />
    </div>
</template>

<style scoped>
.account-login-form .el-alert {
    margin-bottom: 18px;
}

.account-login-form .el-alert p {
    margin: 0 0 8px;
}

.multi-tenant-toggle {
    margin-bottom: 12px;
}

.remember-account {
    margin-bottom: 12px;
}

.login-submit {
    width: 100%;
    margin-top: 4px;
    font-weight: 600;
}
</style>
