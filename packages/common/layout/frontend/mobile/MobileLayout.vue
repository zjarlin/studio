<script setup lang="ts">
import { computed, inject, resolveComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  LAYOUT_REGISTRY_KEY,
  MOBILE_FOOTER_SLOT,
  MOBILE_HEADER_SLOT,
  MOBILE_NAV_SLOT,
  useLayoutSlot,
} from '../extensions.ts'

// 移动业务壳（现场页）。
//
// 三个槽位都可选：顶栏、导航区、底栏。**默认什么都不渲染**——现场页多数只有一个任务，
// 多一条菜单就是多一层「点错」的机会。要导航就由插件注册到 `MOBILE_NAV_SLOT`，
// 需要菜单数据就 inject `MENU_ITEMS`（`SessionLayout` 算一次的那份，后台侧栏读的
// 也是它），于是整份应用里「菜单怎么遍历、哪些可见」只有一份实现。
//
// 底栏另有一条零配置路径：宿主装了 Vant 就渲染 `van-tabbar` 作为默认底栏
// （`/m/home`、`/m/profile`）。这不算「第二套菜单」——它只有两个固定入口，
// 不读导航树；注册型贡献仍然优先，两者不会同时出现。
const registry = inject(LAYOUT_REGISTRY_KEY, undefined)
const route = useRoute()
const router = useRouter()

const tabRoutes = {
  home: '/m/home',
  me: '/m/profile',
} as const

function visibleEntries(
  slot: typeof MOBILE_HEADER_SLOT | typeof MOBILE_NAV_SLOT | typeof MOBILE_FOOTER_SLOT,
) {
  const entries = useLayoutSlot(registry, slot)
  return computed(() => entries.value
    .filter(entry => !entry.visible || entry.visible(route))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))
}

const header = visibleEntries(MOBILE_HEADER_SLOT)
const nav = visibleEntries(MOBILE_NAV_SLOT)
const footer = visibleEntries(MOBILE_FOOTER_SLOT)

/** 宿主是否装了 Vant：装了才把 `van-tabbar` 当默认底栏（未注册时 resolveComponent 返回字符串）。 */
const VanTabbar = resolveComponent('van-tabbar')
const VanTabbarItem = resolveComponent('van-tabbar-item')
const hasVantTabbar = computed(() => typeof VanTabbar !== 'string')

const activeTab = computed(() => (route.path === tabRoutes.me ? 'me' : 'home'))

function navigateToTab(name: string | number) {
  if (name === 'home' || name === 'me') {
    void router.push(tabRoutes[name])
  }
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
      <slot><RouterView /></slot>
    </main>
    <footer v-if="$slots.footer || footer.length || hasVantTabbar">
      <slot name="footer">
        <component
          :is="entry.component"
          v-for="entry in footer"
          :key="entry.id"
          :class="entry.className"
        />
        <!-- 默认底栏只在没有注册型底栏时才出现，避免两块底栏叠在一起。 -->
        <component
          :is="VanTabbar"
          v-if="!footer.length && hasVantTabbar"
          :model-value="activeTab"
          fixed
          placeholder
          safe-area-inset-bottom
          @change="navigateToTab"
        >
          <component :is="VanTabbarItem" name="home" icon="wap-home-o">主页</component>
          <component :is="VanTabbarItem" name="me" icon="contact">我的</component>
        </component>
      </slot>
    </footer>
  </div>
</template>
