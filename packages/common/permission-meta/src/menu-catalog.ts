// 菜单默认值从模板声明生成；包名和稳定标识共同决定身份，展示名称不参与身份计算。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'vue/compiler-sfc'
import { walkMarked, type AstNode } from './meta.ts'
import { collectVueFiles } from './vite.ts'
import type { PagePackage } from './page-packages.ts'

export interface MenuDeclaration {
  metaId: string
  packageName: string
  name: string
  component: string
  componentName: string
  path: string
  parentMetaId: string | null
  icon: string
  sort: number
  type: number
  visible: boolean
  status: number
  keepAlive: boolean
  alwaysShow: boolean
  permission: string
}

export interface MenuCatalog {
  schemaVersion: 1
  application: string
  packages: string[]
  menus: MenuDeclaration[]
}

export function collectMenuCatalog(root: string, packages: readonly PagePackage[], hostViews: readonly string[] = ['src/views']): MenuCatalog {
  const host = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string }
  const sources = [...hostViews.map((views) => ({ name: host.name, views: path.resolve(root, views) })), ...packages]
  const declarations = new Map<string, MenuDeclaration>()
  for (const source of sources) {
    for (const relative of collectVueFiles(source.views, ['.'])) {
      const file = path.join(source.views, relative)
      const content = readFileSync(file, 'utf8')
      if (!content.includes('v-meta')) {
        continue
      }
      const parsed = parse(content, { filename: file })
      if (parsed.errors.length > 0) {
        throw new Error(`${file}: ${parsed.errors.join(', ')}`)
      }
      const ast = parsed.descriptor.template?.ast
      if (!ast) {
        continue
      }
      walkMarked(ast as unknown as AstNode, (hit) => {
        if (hit.issues.length > 0) {
          throw new Error(`${file}: ${hit.issues.join(', ')}`)
        }
        if (hit.fields.page !== 'true') {
          return
        }
        const fields = hit.fields
        const component = relative.replace(/\.vue$/, '').replaceAll('\\', '/')
        if (!fields.name || !fields.path?.startsWith('/')) {
          throw new Error(`${file}: 页面 v-meta 必须声明 name 和绝对 path`)
        }
        if (!hit.explicitId) {
          throw new Error(`${file}: 页面必须声明稳定的 v-meta:id 锚点`)
        }
        const parent = fields.parent
        if (parent && (!parent.startsWith('/') || !fields.group || !fields.path.startsWith(`${parent}/`))) {
          throw new Error(`${file}: parent 必须是 path 的父路径，且声明 group 作为目录名称`)
        }
        const parentMetaId = parent ? `directory:${parent}` : null
        if (parentMetaId && parent) {
          addDeclaration(declarations, {
            ...defaults(), metaId: parentMetaId, packageName: '', name: fields.group!,
            path: parent, component: '', type: 1, parentMetaId: null,
          })
        }
        const sort = Number(fields.order ?? '0')
        if (!Number.isSafeInteger(sort)) {
          throw new Error(`${file}: order 必须是整数`)
        }
        addDeclaration(declarations, {
          ...defaults(), metaId: `${source.name}:${hit.explicitId}`,
          packageName: source.name, name: fields.name, component,
          path: parent ? fields.path.slice(parent.length + 1) : fields.path,
          parentMetaId, icon: fields.icon ?? '', sort,
          visible: fields.hidden !== 'true', status: fields.disabled === 'true' ? 0 : 1,
          keepAlive: fields.keepAlive !== 'false', permission: fields.permission ?? '',
          componentName: fields.componentName ?? '',
        })
      })
    }
  }
  return {
    schemaVersion: 1, application: host.name,
    packages: [...new Set(sources.map((source) => source.name))].sort(),
    menus: [...declarations.values()].sort((left, right) => left.metaId.localeCompare(right.metaId)),
  }
}

function defaults() {
  return { componentName: '', icon: '', sort: 0, type: 2, visible: true, status: 1, keepAlive: true, alwaysShow: true, permission: '' }
}

function addDeclaration(target: Map<string, MenuDeclaration>, declaration: MenuDeclaration): void {
  const previous = target.get(declaration.metaId)
  if (previous && (declaration.type !== 1 || JSON.stringify(previous) !== JSON.stringify(declaration))) {
    throw new Error(`菜单标识重复或目录声明冲突：${declaration.metaId}`)
  }
  target.set(declaration.metaId, declaration)
}
