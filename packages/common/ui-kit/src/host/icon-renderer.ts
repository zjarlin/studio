/**
 * 宿主图标渲染端口。
 *
 * ui-kit 的 `Icon` 必须能画 `ep:xxx` / 任意 iconify 集合（`radix-icons`、`mdi`……），
 * 但「iconify 集合怎么变成 SVG」在不同宿主里由不同的构建插件决定：
 * iot-platform 用 `vite-plugin-purge-icons`（它生成虚拟模块 `@purge-icons/generated`），
 * 其它宿主可能用别的管线，或者根本不裁剪（运行期按需请求）。
 *
 * 共享包不能直接 `import '@purge-icons/generated'`：那是某个宿主的构建产物，
 * 没装该插件的宿主连类型都解析不到（water-treatment 前端构建 #57 的 TS2307 就是这么来的）。
 * 所以这里只声明端口，宿主在启动时注入自己的实现；未注入时按「不渲染」处理，
 * 保留空 span，等宿主的 SVG 管线本身接管（`span.iconify[data-icon]` 是该生态的通用约定）。
 */
export interface IconRendererPort {
  /**
   * 把 iconify 名（`ep:plus`、`mdi:apple`）渲染成 SVG。
   * 返回 `null` / `undefined` 表示当前宿主没有这个图标（组件会保留空 span 让宿主 SVG 管线兜底）。
   */
  renderSVG(icon: string, options?: Record<string, unknown>): SVGElement | null | undefined
}

let port: IconRendererPort | undefined

/** 注入宿主的 iconify 渲染实现；传 undefined 可退回「不渲染」。 */
export function configureIconRenderer(next: IconRendererPort | undefined): void {
  port = next
}

/** 当前宿主的渲染实现；未注入时为 undefined。 */
export function iconRenderer(): IconRendererPort | undefined {
  return port
}
