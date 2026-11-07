// 内置的菜单贡献者：只负责把页面 v-meta 解释成目录/页面声明。
// 其他资源类型（动作、接口、字典……）实现 CatalogExtension 即可，不需要改这里。
import { walkMarked } from '../meta.ts'
import type { CatalogExtension, CatalogSourceFile, MenuDeclaration } from './contracts.ts'

export function menuCatalogExtension(): CatalogExtension {
  return {
    name: 'menu',
    provides: ['menu'],
    scanFile(file) {
      if (file.ast === undefined || !file.content.includes('v-meta')) {
        return
      }
      const menus: MenuDeclaration[] = []
      walkMarked(file.ast, (hit) => {
        if (hit.issues.length > 0) {
          throw new Error(`${file.path}: ${hit.issues.join(', ')}`)
        }
        if (hit.fields.page !== 'true') {
          return
        }
        const fields = hit.fields
        if (!fields.name || !fields.path?.startsWith('/')) {
          throw new Error(`${file.path}: 页面 v-meta 必须声明 name 和绝对 path`)
        }
        if (!hit.explicitId) {
          throw new Error(`${file.path}: 页面必须声明稳定的 v-meta:id 锚点`)
        }
        const parent = fields.parent
        if (parent && (!parent.startsWith('/') || !fields.group || !fields.path.startsWith(`${parent}/`))) {
          throw new Error(`${file.path}: parent 必须是 path 的父路径，且声明 group 作为目录名称`)
        }
        const parentMetaId = parent ? `directory:${parent}` : null
        if (parentMetaId && parent) {
          menus.push({
            ...defaults(), metaId: parentMetaId, packageName: '', name: fields.group!,
            path: parent, component: '', type: 1, parentMetaId: null,
          })
        }
        const sort = Number(fields.order ?? '0')
        if (!Number.isSafeInteger(sort)) {
          throw new Error(`${file.path}: order 必须是整数`)
        }
        menus.push({
          ...defaults(), metaId: `${file.packageName}:${hit.explicitId}`,
          packageName: file.packageName, name: fields.name, component: componentPath(file),
          path: parent ? fields.path.slice(parent.length + 1) : fields.path,
          parentMetaId, icon: fields.icon ?? '', sort,
          visible: fields.hidden !== 'true', status: fields.disabled === 'true' ? 0 : 1,
          keepAlive: fields.keepAlive !== 'false', permission: fields.permission ?? '',
          componentName: fields.componentName ?? '',
        })
      })
      return { menus }
    },
  }
}

function componentPath(file: CatalogSourceFile): string {
  return file.relativePath.replace(/\.vue$/, '').replaceAll('\\', '/')
}

function defaults(): Omit<MenuDeclaration, 'metaId' | 'packageName' | 'name' | 'component' | 'path' | 'parentMetaId'> {
  return { componentName: '', icon: '', sort: 0, type: 2, visible: true, status: 1, keepAlive: true, alwaysShow: true, permission: '' }
}
