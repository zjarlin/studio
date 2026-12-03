<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { homePage } from '@ui-kit/host/router'
import {
    isPathAccessible,
    menuAccessPending,
    menuAssemblyError
} from '@ui-kit/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { t } from '@zjarlin/i18n/messages'
import { mobileHomePathOf } from '@ui-kit/host/router'
import { entryTargetOf } from './entry-target.mjs'
import { useIsMobile } from './viewport.ts'

// 重试复用布局里唯一的装配入口：布局监听该事件后强制重取身份与权限。
const reload = () => window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))

const router = useRouter()
const route = useRoute()
const isMobile = useIsMobile()
// 装配彻底失败（自动重试也没救回来）：错误态 + 重试，不落到个人中心去挂一条告警条。
const failed = computed(() => !menuAccessPending.value && Boolean(menuAssemblyError.value))

/**
 * 应用根入口。
 *
 * `/` 不能直接 redirect 到 `homePage ?? '/user/profile'`：首页地址来自菜单，
 * 首帧还没装配时 homePage 必然为空，redirect 会把「进首页」改写成一个具体页面，
 * 装配失败时用户就被丢到个人中心；登录回跳也会把这个退化目标当成原始地址。
 * 这里改成先渲染装配态，等 homePage 就绪再跳，装配失败则就地显示错误态。
 */
watchEffect(() => {
    // 只在入口门「自己是当前页」时才跳。
    //
    // 这个组件挂在 `/`，而布局把页面包在 `<KeepAlive>` 里：离开 `/` 后实例不会销毁，
    // 它的副作用也不会暂停（Vue 的 KeepAlive 只移动 DOM，不 pause scope）。
    // 于是 `homePage` / `menuAccessPending` 的任何变化都会在后台把这个 effect 叫醒，
    // 而它当年是无条件 `router.replace(首页)` —— 用户点侧栏进 `/iot/device` 后
    // 被硬拽回 `/home`（`afterEach` 里能看到 `push /iot/device` 紧跟着 `replace /home`）。
    // 以当前路由为准：不在 `/` 上就没有「进首页」这件事要做。
    if (route.name !== 'app-entry') return
    if (menuAccessPending.value || menuAssemblyError.value) return
    // 落点规则在 `entry-target.mjs`（纯函数，`node --test` 可钉）：窄屏且有移动首页时先看那一页，
    // 否则看授权菜单的首页，都没有就退到个人中心。
    //
    // 「窄屏先看移动首页」是**入口**的事，不是壳的事：页面形状仍由 `v-meta.layout` 决定，
    // 这里只是替用户挑一个为单列排过的首页 —— 桌面首页在手机上虽然也能用（侧栏收成抽屉），
    // 但一屏驾驶舱挤在 375px 里没有任何可读性。
    // 移动首页的地址现问（按路由名 `MobileHome`）：目录 URL 属于运行期菜单配置。
    const mobileHomePath = mobileHomePathOf()
    const target = entryTargetOf({
        isMobile: isMobile.value,
        homePath: homePage.value?.path,
        mobileHomePath:
            mobileHomePath !== undefined && isPathAccessible(mobileHomePath) ? mobileHomePath : undefined
    })
    void router.replace(target)
})
</script>

<template>
    <section v-if="failed" class="error-page error-state" role="alert">
        <ElResult icon="warning" :title="menuAssemblyError" :sub-title="t('app.navigationFailedHint')">
            <template #extra>
                <ElButton type="primary" @click="reload">{{ t('app.retryNavigation') }}</ElButton>
            </template>
        </ElResult>
    </section>
    <section v-else class="page-pending" aria-busy="true" :aria-label="t('app.pageLoading')">
        <ElSkeleton animated>
            <template #template>
                <ElSkeletonItem variant="h1" style="width: 28%" />
                <ElSkeletonItem variant="text" style="width: 100%; margin-top: 18px" />
                <ElSkeletonItem variant="text" style="width: 96%" />
                <ElSkeletonItem variant="text" style="width: 88%" />
                <ElSkeletonItem variant="text" style="width: 92%; margin-top: 10px" />
                <ElSkeletonItem variant="text" style="width: 60%" />
            </template>
        </ElSkeleton>
        <p class="page-pending-hint">{{ t('app.pageLoading') }}</p>
    </section>
</template>
