import type { Component } from 'vue'
import { LayoutHeaderContribution } from './extensions.ts'
import ThemeToggle from './ThemeToggle.vue'

/**
 * 顶栏的**主题切换**贡献。
 *
 * 这个按钮以前写死在 `ShellHeader.vue` 的模板里，于是同一个「顶栏多一个按钮」的扩展点
 * 在文档里是 `LayoutHeaderContribution`、在代码里却有一半按钮不走它。现在它和租户选择器
 * （`system-tenant/tenant-selector`，`order = 100`）、插件市场入口（`order = 120`）一样，
 * 是容器里的一条多绑定：
 *
 * - **注册**：`LayoutHeaderThemeCompiletimePlugin`（`frontend/di.ts`）在 `apply` 里
 *   `ctx.di.contribute(LayoutHeaderContribution, …)`，装卸随它自己的 Fiber；
 * - **消费**：`AdminLayout` 的 `useAll(HeaderContribution)` 交给 `ShellHeader` 渲染（`LayoutHeaderContribution` 是同引用兼容别名）。
 *
 * `order = 130` 不是随手挑的：它把按钮固定在贡献块**末尾**、全屏与设置之前，
 * 与写死时 [租户 → 市场 → 主题 → 全屏 → 设置] 的顺序逐位一致
 * （`ui/scripts/verify-plugin-market-header.mjs` 有几何断言）。
 *
 * 为什么不让业务包贡献它：主题是**壳自己的**能力（`settings.dark` 属于宿主偏好，
 * 设置抽屉与登录页也在改它），不是某个功能包的业务入口；本包在 `common`，
 * 只有它能在不引入任何业务依赖的前提下装上这个按钮。
 */
export class ThemeToggleHeaderContribution extends LayoutHeaderContribution {
  readonly id = 'layout/theme-toggle'
  readonly component: Component = ThemeToggle
  override readonly order = 130
}
