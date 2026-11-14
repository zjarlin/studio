#!/usr/bin/env node
// 「一个功能 = 一个包 = 装一个依赖就完整组装」的门禁入口。
//
// 用法（在应用仓库根）：
//   node studio/scripts/feature-package-check/cli.mjs [appRoot]
//
// 只读，不写任何文件；CI 里作为独立步骤，非 0 即中断构建。
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { checkAdminTemplate } from './template.mjs'
import { checkFeaturePackages, checkHostDependencies, checkInstalledMenus, checkSharedDirectoryAnchors, summarize, CONTRACT } from './index.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// 默认把「本脚本所在仓库」当作应用根：studio/scripts/<x> -> 上溯三级。
const appRoot = resolve(process.argv[2] ?? resolve(here, '../../..'))

if (!existsSync(resolve(appRoot, 'studio', 'packages'))) {
  console.error(`[feature-package-check] 不是应用仓库根（缺少 studio/packages）：${appRoot}`)
  process.exit(2)
}

const coverage = summarize(appRoot)
const { problems } = checkFeaturePackages(appRoot)

// `summarize` 覆盖所有带 src/views 的目录，`checkFeaturePackages` 只深入已合规的包；
// 这里补上「有页面目录但入口不成形」的缺口，避免半成品包静默通过。
const reported = new Set(problems.map((p) => p.slice(0, p.search(/[：(:]/))))
for (const item of coverage) {
  if (item.pages !== null || reported.has(item.key)) continue
  const reason = item.name === '(无 package.json)' ? '缺少 package.json' : `package.json 未导出 \`${CONTRACT.pagesExport}\``
  problems.push(`${item.key}：有 ${CONTRACT.viewsDirective}/ 但${reason}`)
}

// 第七条：后端下发的菜单页面必须来自「宿主真的装了」的功能包，否则点进去是空页
// （water-treatment 的告警/规则就是这样丢的：包拆出来了，宿主没加依赖）。
const menuCheck = checkInstalledMenus(appRoot)
problems.push(...menuCheck.problems)

// 第八条：宿主声明的 studio 依赖必须真实存在，否则「装一个依赖」在干净检出上就失败
// （water-treatment 的 main 曾引用 studio 里不存在的 @zjarlin/axios-configuration）。
problems.push(...checkHostDependencies(appRoot).problems)

// 第九条：跨包共享的目录必须由每个页面自己写 parent，否则拆包 / 缺包会让目录 URL 漂走，
// 旧目录行按 URL 认不到 → 停用，目录上的角色授权一并丢失。
problems.push(...checkSharedDirectoryAnchors(appRoot).problems)

// 仓库带 CLI 模板时，同时检查真实生成器的两种宿主布局。
if (existsSync(resolve(appRoot, 'studio/packages/common/cli/templates/admin-shell/package.json'))) {
  problems.push(...await checkAdminTemplate(appRoot))
}

if (problems.length) {
  console.error(`[feature-package-check] 不合格 ${problems.length} 项：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

console.log(
  `[feature-package-check] 通过：${coverage.length} 个页面包都是「一个功能一个包 + 装一个依赖就完备组装」` +
    `（包清单契约、半成品包、依赖声明、平行目录、跨切片引用、悬空引用、共享目录锚点 均为 0）；` +
    `后端下发的 ${menuCheck.components} 个菜单页面都由已安装的功能包提供，` +
    `宿主声明的 studio 依赖全部可解析。`
)
