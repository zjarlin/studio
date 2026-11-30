<script setup lang="ts">
import { CaptchaService } from '@zjarlin/captcha/shared'
import { appConfig } from '@ui-kit/host/config'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { safeRedirect } from '@zjarlin/system-auth/session'
import { defineAsyncComponent, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { login } from './account.ts'
const ServerCaptcha = defineAsyncComponent(() => import('./ServerCaptcha.vue'))
const captcha = useService(CaptchaService, { optional: true })

const props = withDefaults(defineProps<{
    showTenant?: boolean
    rememberAccount?: boolean
    initialAccount?: { username: string; password: string } | null
}>(), {
    showTenant: false,
    rememberAccount: true
})
const route = useRoute()
const router = useRouter()
const rememberedAccountKey = (): string => `${appConfig.appId}:remembered-account:v1`
const storageMessage = ref('')
const readUsername = () => {
    try {
        return props.rememberAccount ? localStorage.getItem(rememberedAccountKey()) || '' : ''
    } catch (error) {
        console.warn('无法读取记住的账号。', error)
        storageMessage.value = t('account.rememberAccountFailed')
        return ''
    }
}
const rememberedUsername = readUsername()
const username = rememberedUsername || props.initialAccount?.username || ''
const initialPassword = props.initialAccount?.username === username ? props.initialAccount.password : ''
const credentials = reactive({ username, password: initialPassword, tenantId: '' })
const remember = ref(Boolean(rememberedUsername))
watch(() => credentials.username, () => {
    if (credentials.password === initialPassword) {
        credentials.password = ''
    }
}, { once: true })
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
        console.warn('无法保存记住的账号。', error)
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
            tenantId: props.showTenant ? credentials.tenantId.trim() : undefined,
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
        <el-alert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon role="alert" />
        <el-alert v-if="storageMessage" :title="storageMessage" type="warning" :closable="false" show-icon />
        <el-form label-position="top" :disabled="busy || !!challenge" @submit.prevent="submit">
            <el-form-item :label="t('account.username')" required>
                <el-input v-model="credentials.username" :aria-label="t('account.username')" autocomplete="username"
                    autofocus />
            </el-form-item>
            <el-form-item :label="t('account.password')" required>
                <el-input v-model="credentials.password" :aria-label="t('account.password')" type="password"
                    show-password autocomplete="current-password" />
            </el-form-item>
            <el-form-item v-if="showTenant" :label="t('account.tenantId')">
                <el-input v-model="credentials.tenantId" :aria-label="t('account.tenantId')" autocomplete="off" />
            </el-form-item>
            <el-checkbox v-if="rememberAccount" v-model="remember" class="remember-account">
                {{ t('account.rememberAccount') }}
            </el-checkbox>
            <el-button class="login-submit" native-type="submit" type="primary" size="large" :disabled="!!challenge"
                :loading="busy">
                {{ t('account.login') }}
            </el-button>
        </el-form>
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

.remember-account {
    margin-bottom: 14px;
}

.login-submit {
    width: 100%;
    margin-top: 8px;
}
</style>
