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
      ...(entry.icon ? { icon: entry.icon } : {}),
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
        directory = {
          key: `dir:${prefix}`,
          title: name,
          ...(name === PERMISSION_DIRECTORY_NAME ? { icon: directoryIconFor(PERMISSION_DIRECTORY_NAME) } : {}),
          order: page.order,
          children: [],
        }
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

/**
 * 菜单目录链：优先 `parentName`，否则沿 `parent` 路径从 `PARENT_SEGMENT_NAMES` 取中文名。
 * 只看路径最后一段会把 `/system` 变成「system」，菜单多出一层英文目录。
 *
 * `parentName` 是字符串时同时给了 `parent`（如 `/system/organization`），前面的目录段
 * （`系统管理`）不能丢：返回整条父路径链，再把声明名当成最深目录。
 */
function parentNamesOf(entry: Entry): readonly string[] {
  const declared = entry.menu?.parentName
  if (Array.isArray(declared)) {
    const names = declared.map((name) => String(name).trim()).filter(Boolean)
    if (names.length > 0) return names
  }
  const parent = entry.menu?.parent
  if (typeof declared === 'string' && declared.trim() !== '') {
    if (parent) {
      const chain = parentChainOfPath(parent)
      if (chain.length > 0) return chain
    }
    return [declared.trim()]
  }
  if (!parent) return []
  return parentChainOfPath(parent)
}

/** 菜单路径段 → 目录中文名；运行时资源与视图树共用同一套段名。 */
export const PARENT_SEGMENT_NAMES: Record<string, string> = {
  system: '系统管理',
  infra: '基础设施',
  biz: '业务管理',
  iot: '物联网',
  log: '日志管理',
  ops: '运维管理',
  assets: '资产管理',
  messages: '消息管理',
  mail: '邮件管理',
  sms: '短信管理',
  notify: '站内信管理',
  organization: '组织权限',
  tenant: '租户管理',
}

/**
 * 菜单路径段组合 → 目录中文名（多段优先于单段）。
 *
 * `/system/organization` 只给单段表会得到「系统管理 / organization」两级目录，
 * 用户要的是「系统管理」下的一级目录「组织权限」；因此按整条路径先查这张表。
 */
export const PARENT_PATH_NAMES: Record<string, string> = {
  '/system/organization': '组织权限',
}

/** 「系统管理」下的权限分组目录名：部门/角色/岗位/租户/租户套餐都挂在这里。 */
export const PERMISSION_DIRECTORY_NAME = '组织权限'

/** 目录路径 → 目录中文名：整条路径优先（如 `/system/organization`），再按最后一段查单段表；未登记的段原样返回。 */
export function directoryNameOfPath(path: string): string {
  if (PARENT_PATH_NAMES[path]) return PARENT_PATH_NAMES[path]
  const segment = path.replace(/^\/+|\/+$/g, '').split('/').pop() ?? ''
  return PARENT_SEGMENT_NAMES[segment] ?? path
}

/** 逐段把父路径翻成目录链：取每段的前缀去查整条路径表，再回落到单段表。 */
export function parentChainOfPath(parent: string): string[] {
  const segments = parent.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
  if (segments.length === 0) return []
  let prefix = ''
  return segments.map((segment) => {
    prefix = `${prefix}/${segment}`
    return directoryNameOfPath(prefix)
  })
}

/** 菜单图标名规整：无头短名原样交给 `Icon`；空值不画（调用方各自有兜底）。 */
export const shellIconName = (name?: string) => name?.trim() || undefined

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
    icon: item.icon ?? (item.children === undefined ? 'document' : directoryIconFor(item.title)),
    data: item,
    ...(item.children === undefined ? {} : { children: shellNavigationItems(item.children) }),
  }))
}
