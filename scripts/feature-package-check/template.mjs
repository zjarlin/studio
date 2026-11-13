#!/usr/bin/env node
// 静态检查真实生成器在 flat / legacy 布局下生成的模板，不安装依赖或启动应用。
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const suffixes = ['', '.ts', '.mts', '.mjs', '.js', '.vue', '/index.ts', '/index.vue']
const imports = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g

export async function checkAdminTemplate(appRoot, editFiles = (files) => files) {
  const studio = join(appRoot, 'studio')
  const { frontendFiles, resolveFrontendConfig } = await import(pathToFileURL(join(studio, 'packages/common/cli/src/frontend.js')))
  const problems = []
  for (const layout of ['flat', 'legacy']) {
    const workspace = join(appRoot, '.template-static-check')
    const parent = layout === 'flat' ? workspace : join(workspace, 'apps/example')
    const ui = join(parent, 'ui')
    const files = editFiles(frontendFiles(parent, 'example', resolveFrontendConfig(workspace), undefined, [], workspace), ui)
    const text = (path) => files.get(join(ui, path))?.toString() ?? ''
    const manifest = JSON.parse(text('package.json'))
    const packageRoots = new Map()
    for (const [name, spec] of Object.entries(manifest.dependencies)) {
      if (!spec.startsWith('file:')) continue
      const target = resolve(ui, spec.slice(5)).replace(join(workspace, 'studio'), studio)
      packageRoots.set(name, target)
      if (!existsSync(join(target, 'package.json'))) problems.push(`${layout}: ${name} 目标不存在 ${target}`)
    }
    const hasFile = (base) => suffixes.some((suffix) => files.has(base + suffix) || (existsSync(base + suffix) && statSync(base + suffix).isFile()))
    for (const [file, content] of files) {
      if (!/\.(vue|ts|mjs|mts)$/.test(file)) continue
      for (const match of content.toString().matchAll(imports)) {
        const spec = match[1]
        let target
        if (spec.startsWith('.')) target = resolve(dirname(file), spec).replace(join(workspace, 'studio'), studio)
        else if (spec.startsWith('@/')) target = join(ui, 'src', spec.slice(2))
        else if (spec.startsWith('@ui-kit/')) target = join(studio, 'packages/common/ui-kit/src', spec.slice(8))
        else if (spec.startsWith('@studio/')) target = join(studio, 'packages', spec.slice(8))
        else if (spec.startsWith('@zjarlin/')) {
          const name = spec.split('/').slice(0, 2).join('/')
          const root = packageRoots.get(name)
          if (!root) { problems.push(`${layout}: ${file} 未声明 ${name}`); continue }
          const subpath = spec.slice(name.length + 1)
          const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
          const key = subpath ? `./${subpath}` : '.'
          const exported = pkg.exports?.[key]
          const direct = typeof exported === 'object' ? exported.import ?? exported.types : exported
          if (typeof direct === 'string') {
            target = join(root, direct)
            // 静态门禁也能在干净检出运行：dist 尚未构建时核对真实源码与构建脚本。
            // 这不证明构建产物存在；独立宿主验收仍必须执行包构建。
            if (!hasFile(target) && direct.startsWith('./dist/') && pkg.scripts?.build) {
              target = join(root, direct.replace('./dist/', './src/').replace(/(?:\.d)?\.js$|\.d\.ts$/, '.ts'))
            }
          }
          else {
            const wildcard = Object.entries(pkg.exports ?? {}).find(([pattern]) => pattern.endsWith('*') && key.startsWith(pattern.slice(0, -1)))
            target = wildcard && typeof wildcard[1] === 'string'
              ? join(root, wildcard[1].replace('*', key.slice(wildcard[0].length - 1)))
              : join(root, subpath)
          }
        }
        if (target && !hasFile(target)) problems.push(`${layout}: ${file} -> ${spec} 缺失路径 ${target}`)
      }
    }
    for (const directory of ['layout', 'compat', 'utils', 'hooks', 'config/axios', 'features/account', 'features/navigation', 'features/system-demo']) {
      if ([...files.keys()].some((file) => file.startsWith(join(ui, 'src', directory) + '/'))) problems.push(`${layout}: 重复壳实现 ${directory}`)
    }
    if (!text('src/router.ts').includes('configureHostRouter({')) problems.push(`${layout}: 缺少 router 端口注入`)
    const main = text('src/main.ts')
    if (main.indexOf('installHostPorts({') < 0 || main.indexOf('installHostPorts({') > main.indexOf('await initializeConfigurationCenter()')) problems.push(`${layout}: 宿主端口必须在配置请求前注入`)
    if (!text('vite.config.ts').includes("'@studio': resolveStudioPackages()")) problems.push(`${layout}: 缺少共享壳 @studio 别名`)
    if (!text('src/pages/examples/crud.vue') || !text('src/pages/examples/tree-table.vue')) problems.push(`${layout}: 教学示例缺失`)
  }
  return problems
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = await checkAdminTemplate(resolve(process.argv[2] ?? join(here, '../../..')))
  for (const problem of problems) console.error(problem)
  if (problems.length) process.exitCode = 1
  else console.log('[admin-template] flat / legacy 路径、声明、共享壳边界与端口顺序通过')
}
