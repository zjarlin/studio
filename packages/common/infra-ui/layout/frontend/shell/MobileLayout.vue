<script setup lang="ts">
import { computed, resolveComponent } from 'vue'
import type { ResolvableToken } from '@zjarlin/cordis-ext/frontend'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
import { useRoute, useRouter } from 'vue-router'
import {
    MobileFooterContribution,
    MobileHeaderContribution,
    MobileLayoutContribution,
    MobileNavContribution,
} from './extensions.ts'
import { MOBILE_HOME_ROUTE, MOBILE_ME_ROUTE, mobileTabPath } from '@zjarlin/navigation/router'

// 移动业务壳（现场页）。
//
// 三个槽位都可选：顶栏、导航区、底栏。**默认什么都不渲染**——现场页多数只有一个任务，
// 多一条菜单就是多一层「点错」的机会。要导航就由插件贡献一条 `MobileNavContribution`，
// 需要菜单数据就 `useService(MENU_ITEMS, { optional: true })`（`useAppShell` 算一次的那份，后台侧栏读的
// 也是它），于是整份应用里「菜单怎么遍历、哪些可见」只有一份实现。
//
// 底栏默认关闭：页面显式声明 `mobileFooter: true`（源码 `defineOptions({ mobileFooter: true })`，
// 由 `router-meta` 采集到 `route.meta`）后，宿主装了 Vant 才渲染默认 `van-tabbar`。
// 两个入口按**路由名**找（`MobileHome` / `MyPageMobile`），不写死 URL：目录地址属于
// 运行期菜单配置，源码里不该有第二份。这不算「第二套菜单」——它只有两个固定入口，
// 不读导航树；注册型贡献仍然优先，两者不会同时出现。
//
// **本壳不挂 `<KeepAlive>`**（正文是裸 `<RouterView />`）：移动页离开即卸载，现场页的任务态
// 由它自己存（草稿、恢复地址），不靠实例驻留 —— 移动端「回来还在原处」靠的是状态恢复，
// 不是实例驻留（后者会让草稿、轮询、画布句柄一直活着）。
//
// 于是页面上的 `defineOptions({ keepAlive: false })` 在本壳里是**无操作**：那个声明管的是
// 后台壳（`AdminLayout` 的 `<KeepAlive>`）进不进缓存，不是「移动端要不要缓存」的开关。
// 少数移动页（`MobileHome`）仍带着 `keepAlive: false`，是从 `v-meta` 原样迁过来的历史值，
// 写了不报错、也不改变移动端行为；要清掉它得连同采集产物一起重新验收，所以先留着。
// 真正决定移动端行为的是本文件有没有 `<KeepAlive>` 这一句。
const route = useRoute()
const router = useRouter()

/**
 * 默认底栏的两项。
 *
 * `path` 现算（`mobileTabPath`）：移动端目录的 URL 由运行期菜单配置决定 —— 管理员改了
 * 目录地址，底栏要跟着走，而不是把人送进 404。没装那个页面时这一项直接不出现。
 */
const defaultTabs = computed(() =>
    (
        [
            { key: 'home', route: MOBILE_HOME_ROUTE, icon: 'wap-home-o', label: '主页' },
            { key: 'me', route: MOBILE_ME_ROUTE, icon: 'contact', label: '我的' },
        ] as const
    ).flatMap((tab) => {
        const path = mobileTabPath(tab.route)
        return path === undefined ? [] : [{ key: tab.key, route: tab.route, path, icon: tab.icon, label: tab.label }]
    }),
)

/**
 * 一个区域的可见贡献。
 *
 * `useAll` 已按 `order` 排好序，这里只做 `visible` 过滤 —— 可见性依赖当前路由，
 * 是移动壳自己的知识，不该下沉到容器。
 */
function visibleEntries<C extends MobileLayoutContribution>(token: ResolvableToken<C>) {
    const entries = useAll(token)
    return computed(() => entries.value.filter(entry => !entry.visible || entry.visible(route)))
}

const header = visibleEntries(MobileHeaderContribution)
const nav = visibleEntries(MobileNavContribution)
const footer = visibleEntries(MobileFooterContribution)

/** 宿主是否装了 Vant：装了才把 `van-tabbar` 当默认底栏（未注册时 resolveComponent 返回字符串）。 */
const VanTabbar = resolveComponent('van-tabbar')
const VanTabbarItem = resolveComponent('van-tabbar-item')
const hasVantTabbar = computed(() => typeof VanTabbar !== 'string')

/**
 * 底栏有两种来源，判据不同，所以 `v-if` 分开写：
 *
 * - 宿主**显式**传了 `footer` 插槽：它自己就在组合这个壳，静默丢掉没有道理
 *   （顶栏、导航区都是「插槽优先」，底栏不该是例外）；
 * - 注册型贡献与默认 `van-tabbar`：这两者会出现在**菜单页**上，必须由页面显式声明
 *   `defineOptions({ mobileFooter: true })`（经 `planMenuRoutes()` 写进 `route.meta`）才渲染，
 *   否则每个现场页都多一条底栏 —— 移动壳的设计前提是「默认什么都不挂」。
 *
 * 判据不能合成一条 `||`：合成之后「宿主传了插槽」会连带把注册型贡献也放出来。
 */
const activeTab = computed(
    () => defaultTabs.value.find((tab) => tab.path === route.path)?.key ?? defaultTabs.value[0]?.key,
)

function navigateToTab(key: string | number) {
    const tab = defaultTabs.value.find((item) => item.key === key)
    if (tab) void router.push(tab.path)
}
</script>

<template>
    <div class="mobile-layout">
        <header v-if="$slots.header || header.length">
            <slot name="header">
                <component :is="entry.component" v-for="entry in header" :key="entry.id" :class="entry.className" />
            </slot>
        </header>
        <nav v-if="$slots.nav || nav.length" class="mobile-layout-nav">
            <slot name="nav">
                <component :is="entry.component" v-for="entry in nav" :key="entry.id" :class="entry.className" />
            </slot>
        </nav>
        <main class="mobile-layout-content">
            <slot>
                <RouterView />
            </slot>
        </main>
        <footer v-if="
            $slots.footer ||
            (route.meta.mobileFooter === true && (footer.length || hasVantTabbar))
        ">
            <slot name="footer">
                <component :is="entry.component" v-for="entry in footer" :key="entry.id" :class="entry.className" />
                <!-- 默认底栏只在没有注册型底栏时才出现，避免两块底栏叠在一起。 -->
                <component :is="VanTabbar" v-if="!footer.length && hasVantTabbar && defaultTabs.length"
                    :model-value="activeTab" fixed placeholder safe-area-inset-bottom @change="navigateToTab">
                    <component :is="VanTabbarItem" v-for="tab in defaultTabs" :key="tab.key" :name="tab.key"
                        :icon="tab.icon">
                        {{ tab.label }}
                    </component>
                </component>
            </slot>
        </footer>
    </div>
</template>
