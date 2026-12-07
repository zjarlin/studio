import type { Component } from 'vue'
import { LayoutHeaderContribution } from './extensions.ts'
import MenuSearchHeader from './MenuSearchHeader.vue'

/**
 * 顶栏的**菜单搜索**贡献（`Ctrl/Cmd+K`）。
 *
 * 为什么自定义而不是像主题按钮那样写死在 `ShellHeader.vue`：主题是「只有壳才画得出来」
 * 的三态（读 `settings.dark`），搜索则是**导航数据**的消费者 —— 它要知道菜单树、要在点中
 * 之后 `router.push`。写成 `LayoutHeaderContribution` 之后，`ShellHeader` 依旧只认识
 * 「一条贡献 = 一个按钮」这一个概念，壳里写死的按钮仍然只有全屏 / 设置 / 头像三个。
 *
 * `order = 90`：排在租户选择器（100）之前，成为右侧操作区最左边的一个。
 * 搜索是「先找再说」的入口，靠外放更符合阅读顺序；130 的末尾位仍然留给主题，
 * 那条是既有规格（`ui/scripts/verify-plugin-market-header.mjs` 有几何断言）。
 */
export class MenuSearchHeaderContribution extends LayoutHeaderContribution {
  readonly id = 'layout/menu-search'
  readonly component: Component = MenuSearchHeader
  override readonly order = 90
  readonly className = 'header-menu-search'
}
