import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_ICON_RENDERER, type IconRendererPort } from '../../shared/icon-renderer.ts'

/**
 * 宿主图标渲染端口。
 *
 * `@zjarlin/ui-icon` 的 `Icon` 必须能画 `ep:xxx` / 任意 iconify 集合（`radix-icons`、`mdi`……），
 * 但「iconify 集合怎么变成 SVG」由各宿主自己的构建管线决定：有的用
 * `vite-plugin-purge-icons`（虚拟模块 `@purge-icons/generated`），有的在运行期按需请求。
 *
 * 共享包不能直接 `import '@purge-icons/generated'`：那是某个宿主的构建产物，
 * 没装该插件的宿主连类型都解析不到。所以宿主把实现绑定到 `HOST_ICON_RENDERER`；
 * 未绑定时不渲染，保留空 span 等宿主的 SVG 管线接管
 * （`span.iconify[data-icon]` 是该生态的通用约定）。
 */
export type { IconRendererPort } from '../../shared/icon-renderer.ts'

let port: IconRendererPort | undefined = getServiceOptional(HOST_ICON_RENDERER)

onResolverChange(() => {
  port = getServiceOptional(HOST_ICON_RENDERER)
})

/** 当前宿主的渲染实现；未绑定时为 undefined。 */
export function iconRenderer(): IconRendererPort | undefined {
  return port
}
