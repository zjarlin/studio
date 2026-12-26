import { resolvePagePath, type Entry } from '../../kernel/registry'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import { directoryIconFor } from './menuIcons'

/** 顶栏导航节点：叶子有路径，目录只有子节点。 */
export interface ShellMenuItem {
  key: string
  title: string
  icon?: string
  path?: string
  order: number
  children?: ShellMenuItem[]
}

export interface ShellMenuPage extends ShellMenuItem {
  path: string
  entry: Entry
}

/** 将页面声明转成可搜索的叶子项；隐藏页不参与导航和搜索。 */
export function shellMenuPages(entries: readonly Entry[]): ShellMenuPage[] {
  return entries
    .filter((entry) => entry.slot === undefined && entry.menu?.hidden !== true)
    .map((entry) => ({
      key: `page:${entry.id}`,
      title: entry.title,
      ...(entry.icon === undefined ? {} : { icon: entry.icon }),
      path: resolvePagePath(entry),
      order: entry.menu?.order ?? 0,
      entry,
    }))
    .sort((left, right) => left.order - right.order || left.title.localeCompare(right.title, 'zh-CN') || left.path.localeCompare(right.path))
}

/** 按 `menu.parentName` 组装目录；同一目录在所有插件声明间复用。 */
export function buildShellMenu(entries: readonly Entry[]): ShellMenuItem[] {
  const roots: ShellMenuItem[] = []
  for (const page of shellMenuPages(entries)) {
    const names = parentNamesOf(page.entry)
    let level = roots
    let prefix = ''
    for (const name of names) {
      prefix = `${prefix}/${name}`
      let directory = level.find((item) => item.key === `dir:${prefix}` && item.children !== undefined)
      if (directory === undefined) {
        directory = { key: `dir:${prefix}`, title: name, order: page.order, children: [] }
        level.push(directory)
      }
      directory.order = Math.min(directory.order, page.order)
      if (directory.children === undefined) throw new Error(`目录节点缺少子项：${directory.key}`)
      level = directory.children
    }
    level.push(page)
  }
  sortNodes(roots)
  return roots
}

export function flattenShellMenu(items: readonly ShellMenuItem[]): ShellMenuPage[] {
  return items.flatMap((item) => item.children ? flattenShellMenu(item.children) : [item as ShellMenuPage])
}

function parentNamesOf(entry: Entry): readonly string[] {
  const declared = entry.menu?.parentName
  if (Array.isArray(declared)) return declared.map((name) => String(name).trim()).filter(Boolean)
  if (typeof declared === 'string' && declared.trim() !== '') return [declared.trim()]
  const parent = entry.menu?.parent?.replace(/^\/+|\/+$/g, '')
  return parent ? [parent.split('/').at(-1)!] : []
}

function sortNodes(nodes: ShellMenuItem[]): void {
  nodes.sort((left, right) => left.order - right.order || left.title.localeCompare(right.title, 'zh-CN') || left.key.localeCompare(right.key))
  for (const node of nodes) {
    if (node.children) sortNodes(node.children)
  }
}

/** 把宿主菜单转成共享导航组件的数据契约；叶子 ID 始终是真实落点路径。 */
export function shellNavigationItems(items: readonly ShellMenuItem[]): NavigationItem[] {
  return items.map((item) => ({
    id: item.path ?? item.key,
    label: item.title,
    icon: item.icon ?? (item.children === undefined ? 'page' : directoryIconFor(item.title)),
    data: item,
    ...(item.children === undefined ? {} : { children: shellNavigationItems(item.children) }),
  }))
}
