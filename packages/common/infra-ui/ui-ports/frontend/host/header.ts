import { Contribution } from '@zjarlin/cordis-ext/frontend'
import type { Component } from 'vue'

/**
 * 顶栏右上角图标贡献点（中性宿主端口）。
 *
 * 壳（如 std-studio 底座的 `ShellHeader`）与可独立装卸的功能包（例如插件市场）不能互相 import：
 * 前者需要消费右上角入口，后者需要向底座贡献图标。把 token 放在最底层的
 * `@zjarlin/ui-ports`，两侧只依赖同一个抽象类 token，既不产生包级环，也不需要
 * 「谁认识谁」的反向依赖。
 *
 * 生命周期与普通贡献点一致：模块级静态项用 `@Single(HeaderContribution)`，
 * 可装卸插件在 Fiber 内用 `ctx.di.contribute(HeaderContribution, value)`，
 * 卸载时绑定随 Fiber 自动摘除。
 */
export abstract class HeaderContribution extends Contribution {
  abstract readonly component: Component
  readonly className?: string
}
