#!/usr/bin/env node
// 命名门禁入口：包名 kebab、组件目录 kebab、组件名 Pascal，且四处同名。
//
// 用法（在应用仓库根）：
//   node studio/scripts/naming-check/cli.mjs [appRoot]
//
// 只读，不写任何文件；非 0 即中断构建。
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { checkNaming } from './index.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = resolve(process.argv[2] ?? resolve(here, '../../..'))

if (!existsSync(resolve(appRoot, 'studio', 'packages'))) {
  console.error(`[naming-check] 不是应用仓库根（缺少 studio/packages）：${appRoot}`)
  process.exit(2)
}

const { problems, packages, componentDirs, componentFiles, identifierDirs } = checkNaming(appRoot)
if (problems.length) {
  console.error(`[naming-check] 不合格 ${problems.length} 项：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log(
  `[naming-check] 通过：${packages} 个包名都是 kebab-case，` +
    `${identifierDirs} 个标识目录名不含大写，` +
    `${componentDirs} 个组件目录都是 kebab-case，${componentFiles} 个组件文件名都是 PascalCase，` +
    `目录 / 文件 / defineOptions 三处名字一致。`
)
