<script setup lang="ts">
// **按文件直取** `MenuSearch.vue`，不走包目录的 barrel：那个 barrel 同时 re-export
// `NavigationMenu.vue`（`<script lang="tsx">`），而宿主 `vitest.catalog.config.ts`
// 只装了 `@vitejs/plugin-vue`、没有 JSX 插件 —— 值导入一次就会让整份用例在收集阶段
// 挂成 `Failed to parse source … invalid JS syntax`，看起来像「这个包里没有测试」。
import MenuSearch from '@ui-kit/components/navigation-menu/MenuSearch.vue'
import type { NavigationItem } from '@ui-kit/components/navigation-menu'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { MENU_ITEMS } from './extensions.ts'

/**
 * 顶栏菜单搜索的**宿主半边**：取菜单树、跳转、文案。
 *
 * `MenuSearch` 本身是纯展示组件（`select(id)` 交出去就算完），所以「点了之后去哪」
 * 只能由这个包决定 —— 而本包恰恰是壳，`AdminLayout` 里侧栏的 `@select` 也是同一句
 * `router.push(id)`。两边指到同一处，搜索才不会出现「侧栏能到、搜索找不到」的第二个结论。
 *
 * 菜单树读 `MENU_ITEMS`（`useAppShell` 算一次、经 `bindScopedService` 注入的那份，
 * 侧栏与移动导航条读的也是它）。一条都没有时不渲染按钮：未装菜单装配的宿主
 * （独立预览、截图夹具）里没有可搜的东西，凭空画一个点了没反应的按钮只会误导。
 *
 * 根节点是 `<span>` 而不是直接渲染 `MenuSearch`：`ShellHeader` 会给每条贡献透传
 * `class`（`contribution.className`），而 `MenuSearch` 的模板是「按钮 + 弹窗」两个根节点
 * 的 fragment —— 属性落到 fragment 上会被丢弃并报 Extraneous attributes。这里用一层
 * 稳定的外壳元素接住它，外壳本身只做布局。
 */
const items = useService(MENU_ITEMS, { optional: true })
const router = useRouter()
const menuItems = computed<NavigationItem[]>(() => items?.value ?? [])

/**
 * 外链不交给路由：`push('https://…')` 会得到一个相对路径，最终落成 404。
 * 外链本来就会被 `catalog.mjs` 的 `resolvePath` 滤掉（`://` / `//` 直接不建节点），
 * 所以这条只是兜底 —— 菜单数据一旦来自别处，也不能把浏览器送进不存在的地址。
 */
const open = (id: string) => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(id) || id.startsWith('//')) {
    window.open(id, '_blank', 'noopener')
    return
  }
  void router.push(id)
}
</script>

<template>
  <span class="header-menu-search-slot">
    <MenuSearch
      v-if="menuItems.length"
      :items="menuItems"
      :title="t('app.menuSearch')"
      :placeholder="t('app.menuSearchPlaceholder')"
      :empty-text="t('app.menuSearchEmpty')"
      @select="open"
    />
  </span>
</template>

<style scoped>
.header-menu-search-slot {
  display: inline-flex;
  align-items: center;
}
</style>
