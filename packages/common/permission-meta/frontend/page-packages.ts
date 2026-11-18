// 只发现宿主显式声明的运行时依赖；目录存在或传递依赖都不代表安装了页面能力。
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * 页面目录的两种合法位置，相对包根，按优先级排列。
 *
 * `src/views` 是历史布局（页面包同时承担前端实现，`src/` 下再分 api / components）；
 * `frontend/views` 是功能包布局：一个功能包根下只有 `shared/` + `backend/` + `frontend/`，
 * 前端半边不再包一层 `src/`。两种都必须能被发现，否则页面「搬过去了但注册不上」。
 */
export const PAGE_VIEWS_DIRS = ['src/views', 'frontend/views'] as const

export type PageViewsDir = (typeof PAGE_VIEWS_DIRS)[number]

export interface PagePackage {
  name: string
  entry: string
  /** 页面目录绝对路径（`<包根>/frontend/views`，历史布局是 `<包根>/src/views`）。 */
  views: string
}

/**
 * 页面目录相对包根的段。
 *
 * 不从 `PagePackage` 上单开一个字段：`views` 已经唯一决定了它，多一个字段就多一处
 * 「构造 PagePackage 时忘了写」的失配（外部的夹具、脚本都在直接构造这个对象）。
 */
export function viewsDirOf(views: string): PageViewsDir {
  const normalized = views.replaceAll('\\', '/')
  return PAGE_VIEWS_DIRS.find((segment) => normalized === segment || normalized.endsWith(`/${segment}`)) ?? PAGE_VIEWS_DIRS[0]
}

export function discoverPagePackages(root: string): PagePackage[] {
  const manifestPath = path.resolve(root, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const require = createRequire(manifestPath)
  return Object.keys(manifest.dependencies ?? {}).sort().flatMap((name) => {
    // 资源包可能没有 JS 主入口；通过包清单识别 pages，避免把它们误判为未安装。
    const packageFile = (require.resolve.paths(`${name}/package.json`) ?? [])
      .map((directory) => path.join(directory, name, 'package.json'))
      .find(existsSync)
    if (!packageFile) {
      throw new Error(`依赖未安装：${name}`)
    }
    const definition = JSON.parse(readFileSync(packageFile, 'utf8')) as {
      exports?: Record<string, string | { import?: string; default?: string }>
    }
    const exported = definition.exports?.['./pages']
    if (!exported) {
      return []
    }
    const target = typeof exported === 'string' ? exported : exported.import ?? exported.default
    if (!target?.startsWith('./')) {
      throw new Error(`页面包必须导出本地 pages 入口：${name}`)
    }
    const packageRoot = path.dirname(realpathSync(packageFile))
    const entry = realpathSync(path.resolve(packageRoot, target))
    if (path.relative(packageRoot, entry).startsWith('..')) {
      throw new Error(`页面入口超出包目录：${name}`)
    }
    // 先 `src/views` 再 `frontend/views`；两者都没有时保持历史默认值，让采集端照旧报
    // 「页面锚点没有通过 /pages 导出」，而不是在这里悄悄把一个包判成没有页面。
    const viewsDir = PAGE_VIEWS_DIRS.find((segment) => existsSync(path.join(packageRoot, segment))) ?? PAGE_VIEWS_DIRS[0]
    return [{ name, entry, views: path.join(packageRoot, viewsDir) }]
  })
}
