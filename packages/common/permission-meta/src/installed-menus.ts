// 只把本构建安装的页面交给路由器，空目录自动裁剪；隐藏页仍保留路由。
export interface InstalledMenu {
  path: string
  component?: string | null
  children?: InstalledMenu[]
}

export function filterInstalledMenus<T extends InstalledMenu>(menus: readonly T[], pages: ReadonlySet<string>): T[] {
  return menus.flatMap((menu) => {
    const component = (menu.component || menu.path).split('?')[0]!.replace(/^\/+/, '').replace(/^views\//, '').replace(/\.(vue|tsx)$/, '')
    const children = menu.children ? filterInstalledMenus(menu.children, pages) : []
    const external = /^https?:\/\//.test(menu.path)
    const installed = pages.has(component) || external
    if (!installed && children.length === 0) {
      return []
    }
    return [{ ...menu, ...(menu.children ? { children } : {}) }]
  })
}
