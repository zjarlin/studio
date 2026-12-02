import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 「哪些菜单页面现在不归任何已安装条目所有」的宿主端口。
 *
 * 后端下发的菜单行是**构建期**写进库的（`v-meta` → `menu-catalog.json` → 同步），
 * 而插件市场的装卸是**运行期**的事。两者之间原先没有任何联系，于是有两个真实症状：
 *
 *   1. 卸掉「产品与设备」之后，市场卡片变回「安装」，侧栏的「产品与设备」还在，
 *      点进去照样能开 —— 页面的 `v-meta` 与条目的清单是两份事实；
 *   2. 更糟的一种：菜单在、页面组件在，但它 `inject` 的服务已经被解绑，点进去白屏。
 *
 * 所以市场把「条目清单里声明的页面」投影成这个集合（`PluginMarketManifest.pages`），
 * 菜单层在装配路由与侧栏之前把它减掉。方向是单向的：市场 → 集合 → ui-kit。
 *
 * 为什么是一个端口而不是让 ui-kit 直接读市场服务：`@zjarlin/ui-kit` 是最底层能力包
 * （`plugin-market` 是它的下游），反向 import 会成一条包级环。宿主/市场在组合根绑这个
 * 端口，ui-kit 只读结果。
 */
export interface HostPluginMenusPort {
  /** 当前应由某个**未安装**条目拥有、因而不该出现在侧栏/路由里的页面组件名。 */
  hiddenPageComponents(): ReadonlySet<string>
}

export const HOST_PLUGIN_MENUS: Token<HostPluginMenusPort> =
  Symbol.for('host:plugin-menus')
