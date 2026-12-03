<script setup lang="ts">
// 移动端账号登录表单：与桌面版 `../LoginForm.vue` 共用同一登录协议——
// `../account.ts` 的 login、本地滑块 CaptchaService、服务端挑战 ServerCaptcha、
// `@zjarlin/system-auth/session` 的 safeRedirect，只换交互形态（触屏优先控件、
// 16px 输入防 iOS 聚焦缩放、安全区留白）。两份表单的登录行为必须保持一致：
// 改挑战流程 / 记住账号逻辑时两边同步改。
import { defineAsyncComponent, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { appConfig } from '@ui-kit/host/config'
import { mobileHomePathOf } from '@ui-kit/host/router'
import { CaptchaService } from '@zjarlin/captcha/shared'
// 与桌面版 `../LoginForm.vue` 同一套取法：词条门面来自 `@zjarlin/i18n`，服务用
// `useService`（可选）—— `injectService` 与 `@ui-kit/locales` 都是已经退役的旧出口，
// 桌面板早就改过，移动版是照旧代码复制过来的。
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { safeRedirect } from '@zjarlin/system-auth/session'
import { login } from '../account.ts'
const ServerCaptcha = defineAsyncComponent(() => import('../ServerCaptcha.vue'))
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
            // 窄屏登录成功的落点：守卫深链回跳（redirect 指向移动端页面）时回原地址；
            // 直接打开 /login 的默认落点是移动首页 —— 不能落 '/'（那是入口门，
            // 会按授权菜单跳到桌面首页，手机上是一屏双栏后台）。
            //
            // 移动首页地址按**路由名**现问（`MobileHome`）：目录 URL 属于运行期菜单配置
            // （默认由 `mobile/` 文件夹推成 `/mobile`），源码里写死 `/mobile/home` 会在
            // 管理员改过一次菜单后 404。没装移动端能力包时退回原来的 '/'，由入口门按授权菜单选落点。
            await router.replace(safeRedirect(route.query.redirect, mobileHomePathOf() ?? '/'))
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
    <div class="account-mobile-login-form">
        <el-alert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon role="alert" />
        <el-alert v-if="storageMessage" :title="storageMessage" type="warning" :closable="false" show-icon />
        <el-form label-position="top" :disabled="busy || !!challenge" @submit.prevent="submit">
            <el-form-item :label="t('account.username')" required>
                <el-input v-model="credentials.username" :aria-label="t('account.username')" autocomplete="username"
                    enterkeyhint="next" placeholder=" " />
            </el-form-item>
            <el-form-item :label="t('account.password')" required>
                <el-input v-model="credentials.password" :aria-label="t('account.password')" type="password"
                    show-password autocomplete="current-password" enterkeyhint="go" placeholder=" " />
            </el-form-item>
            <el-form-item v-if="showTenant" :label="t('account.tenantId')">
                <el-input v-model="credentials.tenantId" :aria-label="t('account.tenantId')" autocomplete="off" />
            </el-form-item>
            <el-checkbox v-if="rememberAccount" v-model="remember" class="remember-account">
                {{ t('account.rememberAccount') }}
            </el-checkbox>
            <el-button class="login-submit" native-type="submit" type="primary" :disabled="!!challenge"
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
.account-mobile-login-form {
    display: flex;
    flex-direction: column;
}

.account-mobile-login-form .el-alert {
    margin-bottom: 14px;
}

.account-mobile-login-form .el-alert p {
    margin: 0 0 6px;
}

/* 触屏优先：控件 44px 以上、输入 16px（低于 16px 会触发 iOS 聚焦自动放大）。 */
.account-mobile-login-form :deep(.el-form-item) {
    margin-bottom: 18px;
}

.account-mobile-login-form :deep(.el-form-item__label) {
    margin-bottom: 6px;
    font-size: 14px;
    line-height: 1.4;
}

.account-mobile-login-form :deep(.el-input__wrapper) {
    padding: 4px 14px;
    border-radius: 10px;
}

.account-mobile-login-form :deep(.el-input__inner) {
    height: 40px;
    font-size: 16px;
}

.account-mobile-login-form :deep(.el-checkbox) {
    height: auto;
    margin-bottom: 16px;
    font-size: 14px;
}

.login-submit {
    width: 100%;
    height: 48px;
    margin-top: 4px;
    font-size: 16px;
    border-radius: 12px;
}
</style>
