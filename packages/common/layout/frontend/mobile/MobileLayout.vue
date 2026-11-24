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
// 底栏默认关闭；页面显式声明 `mobileFooter: true` 后，宿主装了 Vant 才渲染默认 `van-tabbar`
// （`/m/home`、`/m/me`）。这不算「第二套菜单」——它只有两个固定入口，
// 不读导航树；注册型贡献仍然优先，两者不会同时出现。
const registry = inject(LAYOUT_REGISTRY_KEY, undefined)
const route = useRoute()
const router = useRouter()

const tabs = [
  { name: 'home', path: '/m/home', icon: 'wap-home-o', label: '主页' },
  { name: 'me', path: '/m/me', icon: 'contact', label: '我的' },
] as const

function visibleEntries(
  slot: typeof MOBILE_HEADER_SLOT | typeof MOBILE_NAV_SLOT | typeof MOBILE_FOOTER_SLOT,
) {
  const entries = useLayoutSlot(registry, slot)
  return computed(() => entries.value
    .filter(entry => !entry.visible || entry.visible(route))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))
}
const footer = visibleEntries(MOBILE_FOOTER_SLOT)

/** 宿主是否装了 Vant：装了才把 `van-tabbar` 当默认底栏（未注册时 resolveComponent 返回字符串）。 */
const VanTabbar = resolveComponent('van-tabbar')
const VanTabbarItem = resolveComponent('van-tabbar-item')
const hasVantTabbar = computed(() => typeof VanTabbar !== 'string')

const activeTab = computed(
  () => tabs.find(tab => tab.path === route.path)?.name ?? tabs[0].name,
)

function navigateToTab(name: string | number) {
  const tab = tabs.find(item => item.name === name)
  if (tab) void router.push(tab.path)
}
</script>

<template>
  <div class="mobile-layout">
    <main class="mobile-layout-content">
      <slot><RouterView /></slot>
    </main>
    <footer
      v-if="
        route.meta.mobileFooter === true &&
          ($slots.footer || footer.length || hasVantTabbar)
      "
    >
      <slot name="footer">
        <!-- 默认底栏只在没有注册型底栏时才出现，避免两块底栏叠在一起。 -->
        <van-tabbar
          v-if="!footer.length && hasVantTabbar"
          :model-value="activeTab"
          fixed
          placeholder
          safe-area-inset-bottom
          @change="navigateToTab"
        >
          <van-tabbar-item
            v-for="tab in tabs"
            :key="tab.name"
            :name="tab.name"
            :icon="tab.icon"
          >
            {{ tab.label }}
          </van-tabbar-item>
        </van-tabbar>
      </slot>
    </footer>
  </div>
</template>
