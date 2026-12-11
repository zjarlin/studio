// `@purge-icons/generated` 的 package.json 只声明了 `types: index.d.js`，而 `exports`
// 没有 `types` 条件；在 `moduleResolution: bundler` 下独立 typecheck 解析不到它。
// 这里只声明本端口实际使用的默认导出形状，运行时仍由宿主构建插件替换虚拟模块。
declare module '@purge-icons/generated' {
  interface PurgeIconify {
    renderSVG(icon: string, options?: Record<string, unknown>): SVGElement | null
  }

  const iconify: PurgeIconify
  export default iconify
}
