import { applyViewOverrides, type ViewOverride } from '../views/model'
import type { Entry } from '../../kernel/registry'
import { parentChainOfPath } from './menu'

/**
 * 菜单树右键编辑：把「注册表条目 + 视图覆盖」投影成可编辑的树，再把编辑结果写回 `studio_view` 覆盖表。
 *
 * 壳的菜单不是 `system_menu` 表：运行时 `studio` 里没有那张表（那是旧 JVM 引擎的模型），
 * 每个菜单项的真实身份是 `Entry.id`，展示属性（名称/图标/排序/隐藏/权限标识）的落点是
 * `studio_view`（与「视图管理」同一张表、同一套判据）。因此这里不引入菜单服务，
 * 只做纯数据投影与校验，写操作由 `Std:views` 注入。
 */

export interface MenuTreeOverride {
  viewId: string
  name?: string | null
  icon?: string | null
  sort?: number | null
  hidden?: boolean | null
  permission?: string | null
}

export interface MenuTreeNode {
  /** 非目录节点的稳定身份，即 `Entry.id`（写覆盖表的 viewId）。 */
  id?: string
  key: string
  label: string
  icon: string
  order: number
  permission: string
  visible: boolean
  /** 目录只用于分组展示，没有实体身份；运行期资源/插件页面均为 false。 */
  directory: boolean
  children?: MenuTreeNode[]
}

function parentNamesOf(entry: Entry): string[] {
  const declared = entry.menu?.parentName
  if (Array.isArray(declared)) {
    const names = declared.map((name) => String(name).trim()).filter(Boolean)
    if (names.length > 0) return names
  }
  if (typeof declared === 'string' && declared.trim() !== '') {
    const parent = entry.menu?.parent
    if (parent) {
      const chain = parentChainOfPath(parent)
      return chain.length > 0 ? chain : [declared.trim()]
    }
    return [declared.trim()]
  }
  const parent = entry.menu?.parent
  if (!parent) return []
  return parentChainOfPath(parent)
}

/**
 * 注册表条目 → 菜单树。与 `views/viewTreeOf` 同形，但键用 `menu` 语义：
 * 目录 `key` 带名称前缀，叶子 `key = id`，方便 `el-tree` 的 `node-key` 稳定展开。
 */
export function menuTreeOf(
  entries: readonly Entry[],
  overrides: Readonly<Record<string, ViewOverride>>,
): MenuTreeNode[] {
  const roots: MenuTreeNode[] = []
  for (const raw of entries) {
    if (raw.slot !== undefined) continue
    if (raw.menu?.hidden === true && overrides[raw.id] === undefined) continue
    const entry = applyViewOverrides([raw], overrides)[0]!
    const order = entry.menu?.order ?? 0
    let level = roots
    let prefix = ''
    for (const name of parentNamesOf(entry)) {
      prefix = `${prefix}/${name}`
      const key = `dir:${prefix}`
      let dir = level.find((item) => item.directory && item.key === key)
      if (!dir) {
        dir = {
          key,
          label: name,
          icon: '',
          order,
          permission: '',
          visible: true,
          directory: true,
          children: [],
        }
        level.push(dir)
      }
      dir.order = Math.min(dir.order, order)
      level = dir.children!
    }
    level.push({
      key: raw.id,
      id: raw.id,
      label: entry.title,
      icon: entry.icon ?? '',
      order,
      permission: entry.menu?.permission ?? '',
      visible: entry.menu?.hidden !== true,
      directory: false,
    })
  }
  const sort = (nodes: MenuTreeNode[]) => {
    nodes.sort((left, right) =>
      left.order - right.order || left.label.localeCompare(right.label, 'zh-CN') || left.key.localeCompare(right.key))
    for (const node of nodes) if (node.children?.length) sort(node.children)
  }
  sort(roots)
  return roots
}

/** 编辑提交：名称必填；排序非数字回落 0；空图标/权限写成 null 表示「用默认」。 */
export function menuOverridePatch(node: Pick<MenuTreeNode, 'id'>, form: {
  label: string
  icon: string
  order: number
  permission: string
  visible: boolean
}): MenuTreeOverride {
  if (!node.id) throw Error('目录节点没有可编辑的实体身份')
  const label = form.label.trim()
  if (!label) throw Error('菜单名称不能为空')
  const order = Number.isFinite(Number(form.order)) ? Number(form.order) : 0
  return {
    viewId: node.id,
    name: label,
    icon: form.icon.trim() || null,
    sort: Math.trunc(order),
    hidden: !form.visible,
    permission: form.permission.trim() || null,
  }
}

/** 定位一个树节点的完整路径标签，作为弹窗标题。 */
export function menuPathLabel(tree: readonly MenuTreeNode[], id: string): string {
  const walk = (nodes: readonly MenuTreeNode[], trail: string[]): string | undefined => {
    for (const node of nodes) {
      if (node.key === id) return [...trail, node.label].join(' / ')
      if (node.children?.length) {
        const found = walk(node.children, [...trail, node.label])
        if (found) return found
      }
    }
    return undefined
  }
  return walk(tree, []) ?? id
}

