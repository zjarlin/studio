<script lang="ts">
import type { LoginCardCredentials, LoginCardLabels } from './login-card.ts'

export type { LoginCardCredentials, LoginCardLabels }
</script>

<script setup lang="ts">
import { Lock, OfficeBuilding, User } from '@element-plus/icons-vue'
import { ElAlert, ElButton, ElForm, ElFormItem, ElInput } from 'element-plus'
import { computed, ref } from 'vue'

const props = withDefaults(defineProps<{
    /** 提交登录；Promise 拒绝时由卡片展示服务端错误并清空密码。 */
    login: (credentials: LoginCardCredentials) => Promise<void>
    initialUser?: string
    initialTenant?: string
    embedded?: boolean
    labels?: Partial<LoginCardLabels>
}>(), {
    initialUser: 'admin',
    initialTenant: 'default',
    embedded: false,
    labels: () => ({})
})

const emit = defineEmits<{ success: [] }>()

const DEFAULTS: LoginCardLabels = {
    user: '账号',
    userPlaceholder: '请输入账号',
    userRequired: '请输入账号',
    password: '密码',
    passwordPlaceholder: '请输入密码',
    adminPasswordPlaceholder: '请输入管理员密码',
    passwordRequired: '请输入密码',
    tenant: '租户',
    tenantPlaceholder: '请输入租户',
    tenantRequired: '请输入租户',
    submit: '登录',
    multiTenant: '多租户登录',
    defaultTenant: '使用默认租户'
}

const text = computed<LoginCardLabels>(() => ({ ...DEFAULTS, ...props.labels }))
const user = ref(props.initialUser)
const password = ref('')
const tenant = ref(props.initialTenant)
/** 租户默认收起：普通账号直接登录默认租户，需要时再切到多租户登录。 */
const showTenant = ref(false)
const busy = ref(false)
const error = ref('')

async function submit() {
    if (busy.value) return
    const effectiveTenant = showTenant.value ? tenant.value.trim() : 'default'
    if (showTenant.value && !effectiveTenant) {
        error.value = text.value.tenantRequired
        return
    }
    if (!user.value.trim()) {
        error.value = text.value.userRequired
        return
    }
    if (!password.value) {
        error.value = text.value.passwordRequired
        return
    }
    error.value = ''
    busy.value = true
    try {
        await props.login({
            user: user.value.trim(),
            tenant: effectiveTenant,
            password: password.value
        })
        emit('success')
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        password.value = ''
    } finally {
        busy.value = false
    }
}

defineExpose({ clearPassword: () => { password.value = '' } })
</script>

<template>
    <section :class="['login-card', { 'login-card-embedded': embedded }]">
        <slot name="header" />
        <ElForm
            class="login-form"
            :size="embedded ? 'default' : 'large'"
            label-position="top"
            @submit.prevent="submit"
        >
            <ElFormItem :label="text.user">
                <ElInput
                    v-model="user"
                    :prefix-icon="User"
                    :placeholder="text.userPlaceholder"
                    autocomplete="username"
                />
            </ElFormItem>
            <ElFormItem v-if="showTenant" :label="text.tenant">
                <ElInput
                    v-model="tenant"
                    :prefix-icon="OfficeBuilding"
                    :placeholder="text.tenantPlaceholder"
                    autocomplete="organization"
                />
            </ElFormItem>
            <ElFormItem :label="text.password">
                <ElInput
                    v-model="password"
                    :aria-label="user === 'admin' ? text.adminPasswordPlaceholder : text.password"
                    type="password"
                    show-password
                    :prefix-icon="Lock"
                    :placeholder="user === 'admin' ? text.adminPasswordPlaceholder : text.passwordPlaceholder"
                    autocomplete="current-password"
                />
            </ElFormItem>
            <ElAlert v-if="error" :title="error" type="error" :closable="false" class="login-error" />
            <ElButton
                native-type="submit"
                class="w-full"
                type="primary"
                :size="embedded ? 'default' : 'large'"
                :loading="busy"
            >
                {{ text.submit }}
            </ElButton>
        </ElForm>
        <footer class="login-footer">
            <button type="button" class="login-switch" @click="showTenant = !showTenant">
                {{ showTenant ? text.defaultTenant : text.multiTenant }}
            </button>
            <slot name="footer" />
        </footer>
    </section>
</template>

<style scoped>
.login-card {
    position: relative;
    width: min(420px, 100%);
    padding: 36px 32px 22px;
    box-sizing: border-box;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 20px;
    background: var(--el-bg-color-overlay, var(--el-bg-color));
    box-shadow:
        0 24px 70px -28px rgba(15, 23, 42, 0.35),
        0 2px 8px rgba(15, 23, 42, 0.04);
}
.login-card-embedded {
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
}
.login-form :deep(.el-form-item) {
    margin-bottom: 16px;
}
.login-form :deep(.el-form-item__label) {
    margin-bottom: 4px;
    padding: 0;
    line-height: 1.4;
    color: var(--el-text-color-regular);
}
.login-form :deep(.el-input__wrapper) {
    border-radius: 10px;
}
.login-error {
    margin-bottom: 12px;
}
.login-footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    margin-top: 6px;
}
.login-switch {
    padding: 4px 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--el-color-primary);
    font-size: 13px;
    line-height: 1.5;
    cursor: pointer;
}
.login-switch:hover {
    background: var(--el-color-primary-light-9);
}
</style>
