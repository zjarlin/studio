<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { ArrowDown, SwitchButton, User, UserFilled } from '@element-plus/icons-vue'
import { getAccountState, logout } from '@zjarlin/ui-ports/host/account'
import { hasSession, isHostAuthConfigured, sessionRevision } from '@zjarlin/ui-ports/host/auth'
import { t } from '@zjarlin/i18n/messages'

type UserMenuExtraCommand = {
    command: string
    label: string
    icon?: Component
    divided?: boolean
}

const props = withDefaults(
    defineProps<{
        /** 下拉菜单顶部展示的身份文本（例如「账号 / 租户」）；不传则不显示。 */
        accountLabel?: string
        /** 宿主追加的下拉命令（账号管理、访问租户等），选中后经 extra-command 事件交还宿主。 */
        extraCommands?: readonly UserMenuExtraCommand[]
    }>(),
    { extraCommands: () => [] }
)
const emit = defineEmits<{ extraCommand: [command: string] }>()

const route = useRoute()
const router = useRouter()
const busy = ref(false)
// 无认证底座不提供登录入口；有认证时，未登录只显示默认头像作为登录按钮，
// 登录后显示用户下拉。sessionRevision 让同一壳在登录 / 退出时立即重新判断。
const authConfigured = computed(() => {
    void sessionRevision.value
    return isHostAuthConfigured()
})
const authenticated = computed(() => authConfigured.value && hasSession())
const goLogin = () => {
    // 最小宿主没有装登录插件时不把人送去不存在的地址（与 HomeEntry 的判断一致）。
    if (!router.hasRoute('login')) return
    const redirect = route.path === '/login' ? undefined : route.fullPath
    void router.push(redirect ? { path: '/login', query: { redirect } } : { path: '/login' })
}
const displayName = computed(
    () =>
        getAccountState().profile?.nickname || getAccountState().profile?.username || t('account.personalCenter')
)
const handleCommand = async (command: string) => {
    if (command === 'profile') {
        await router.push('/user/profile')
        return
    }
    if (command !== 'logout') {
        emit('extraCommand', command)
        return
    }
    if (busy.value) return
    try {
        await ElMessageBox.confirm(t('account.logoutConfirm'), t('account.logout'), {
            confirmButtonText: t('account.logout'),
            cancelButtonText: t('account.cancelLogout'),
            type: 'warning'
        })
    } catch {
        return
    }
    busy.value = true
    try {
        await logout()
    } catch {
        // 请求层已显示失败原因，保留当前会话便于重试。
    } finally {
        busy.value = false
    }
}
</script>

<template>
    <ElDropdown v-if="authenticated" trigger="click" @command="handleCommand">
        <button type="button" class="header-user" :disabled="busy" :aria-label="t('account.userMenu')">
            <ElAvatar :size="26" :src="getAccountState().profile?.avatar || undefined" :icon="UserFilled" />
            <span class="header-user-name">{{ displayName }}</span>
            <ElIcon class="header-user-arrow">
                <ArrowDown />
            </ElIcon>
        </button>
        <template #dropdown>
            <ElDropdownMenu>
                <ElDropdownItem v-if="props.accountLabel" disabled>
                    <span class="max-w-56 break-all">{{ props.accountLabel }}</span>
                </ElDropdownItem>
                <ElDropdownItem command="profile" :icon="User">{{
                    t('account.personalCenter')
                    }}</ElDropdownItem>
                <ElDropdownItem
                    v-for="item in props.extraCommands"
                    :key="item.command"
                    :command="item.command"
                    :icon="item.icon"
                    :divided="item.divided"
                >{{ item.label }}</ElDropdownItem>
                <ElDropdownItem command="logout" :icon="SwitchButton" divided :disabled="busy">{{
                    t('account.logout')
                    }}</ElDropdownItem>
            </ElDropdownMenu>
        </template>
    </ElDropdown>
    <button
        v-else-if="authConfigured && router.hasRoute('login')"
        type="button"
        class="header-user"
        :aria-label="t('account.login')"
        :title="t('account.login')"
        @click="goLogin"
    >
        <ElAvatar :size="26" :icon="UserFilled" />
    </button>
</template>
