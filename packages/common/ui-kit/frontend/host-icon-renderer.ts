// 图标渲染端口（`host:icon-renderer`）的**实现**：iconify 图标名 → SVG。
//
// ## 为什么这个绑定在本包，而不是宿主
//
// 端口契约（`shared/icon-renderer.ts`）、唯一的消费方（`components/icon/Icon.vue`）与
// 实现本身都在这一个包里 —— 按「绑的 token、实现、消费方是否全在同一个包里」的判据，
// 它没有留在宿主的理由。以前它留在宿主，理由是「值来自宿主的构建产物，从 studio 包
// `require.resolve` 不到」；本轮实测那个理由不成立：
//
//   1. `rollup-plugin-purge-icons` 的 `resolveId` 认**三个** id
//      （`@purge-icons/generated` / `vite-plugin-purge-icons/generated` /
//      `rollup-plugin-purge-icons/generated`），与 import 者是谁无关 —— 构建期这条
//      import 被插件截获，不会走 node 解析；
//   2. 没有该插件的场合（单测、独立预览、别的宿主）落到 `@purge-icons/generated`
//      这个 npm 包本身：它只是 `@iconify/iconify` 的再导出（`index.mjs` 一行），
//      没有集合数据时 `renderSVG()` 返回 `null`，`Icon.vue` 保留空 span 等宿主 SVG
//      管线接管 —— 与「未绑定时不渲染」逐字同一个退化行为，不会抛错。
//
// 所以「宿主装了 `vite-plugin-purge-icons`、扫源码把用到的集合内联进产物」这件事，
// 从「宿主必须记得绑一个端口」变成「宿主构建期有那个插件就自动生效」。宿主少一处
// 手写接线，包也不再依赖宿主替它绑实现。
import Iconify from '@purge-icons/generated'
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { HOST_ICON_RENDERER } from '../shared/icon-renderer.ts'

/**
 * 纯端口绑定，不必等 `vue-app`，所以放在 `provide` 阶段。
 *
 * 绑的是**一个对象**而不是一次性函数：`Icon.vue` 在 `watch` 里随时调用，
 * 端口本身无状态（iconify 单例在构建期就被 `addCollection()` 填好了）。
 */
@Single(CompiletimePlugin)
export class IconRendererCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'host/icon-renderer',
    name: '图标渲染',
    description: '把 iconify 图标名渲染成 SVG。'
  }

  override readonly phase = 'provide' as const

  override apply(root: Context): void {
    root.di.bindInstance(HOST_ICON_RENDERER, {
      renderSVG: (icon: string) => Iconify.renderSVG(icon)
    })
  }
}
