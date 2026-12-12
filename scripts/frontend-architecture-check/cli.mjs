#!/usr/bin/env node
// 前端分层门禁入口：`.vue` 里不许有类型/模型/接口定义，也不许自己发请求；
// 页面一律 `useService(shared token)`（可选能力加 `{ optional: true }`），HTTP 默认实现在各包 `backend/`。
//
// 用法（在应用仓库根）：
//   node studio/scripts/frontend-architecture-check/cli.mjs [appRoot] [--json] [--update-baseline]
//   node studio/scripts/frontend-architecture-check/cli.mjs [appRoot] --host-plugin-lifecycle
//
// 只读，除非显式 `--update-baseline`（把当前全部违规写进例外台账，仅用于首批登记）。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, writeFileSync } from 'node:fs'
import {
  checkControllerPeerBackendImports,
  checkHostPluginImplementations,
  checkPluginBackendImports,
  checkHostTokenOwnership,
  checkVueInjection,
  checkVueTypes,
  checkVueTransport,
  checkPackageServiceContract,
  checkTransportInjection
} from './rules.mjs'
import { BASELINE_FILE, readBaseline, splitByBaseline, validateExceptions } from './baseline.mjs'
import { hostRootFrom, studioRel } from '../lib/packages.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// 仓库根：宿主检出与 studio 单独检出的层数不同，用与 `packages.mjs` 同一口径的探测。
const appRoot = resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? hostRootFrom(import.meta.url))
const json = process.argv.includes('--json')
const updateBaseline = process.argv.includes('--update-baseline')

// 两种检出形态：宿主是 `studio/packages`，studio 单独检出是 `packages`。
if (!existsSync(join(appRoot, studioRel(appRoot, 'packages')))) {
  console.error(`[frontend-architecture] 不是应用仓库根（缺少 studio/packages 或 packages）：${appRoot}`)
  process.exit(2)
}

if (process.argv.includes('--host-plugin-lifecycle')) {
  const findings = [
    ...checkPluginBackendImports(appRoot),
    ...checkControllerPeerBackendImports(appRoot),
    ...checkHostPluginImplementations(appRoot),
  ]
  for (const item of findings) console.error(`${item.file}:${item.line} [${item.rule}] ${item.message}`)
  console.log(`[host-plugin-lifecycle] R4.1 检出 ${findings.length} 项`)
  process.exit(findings.length ? 1 : 0)
}

const findings = [
  ...checkHostTokenOwnership(appRoot),
  ...checkVueInjection(appRoot),
  ...checkVueTypes(appRoot),
  ...checkVueTransport(appRoot),
  ...checkControllerPeerBackendImports(appRoot),
  ...checkPackageServiceContract(appRoot),
  ...checkTransportInjection(appRoot)
]

const baseline = readBaseline(appRoot, 'studio/scripts/frontend-architecture-check')
const baselineProblems = validateExceptions(baseline.exceptions)
if (baselineProblems.length) {
  console.error(`[frontend-architecture] 例外台账损坏 ${baselineProblems.length} 条：`)
  for (const p of baselineProblems) console.error(`  - ${baseline.file} ${p}`)
  process.exit(2)
}

if (updateBaseline) {
  // 例外按「规则 + 文件 + 符号」唯一：同一文件里 8 处 `request.get` 记一条就够，
  // 8 条重复项只会让「失效例外」统计失真（一处修好，另外 7 条仍留在台账里）。
  const unique = new Map()
  for (const item of findings) {
    const key = `${item.rule}\u0000${item.file}\u0000${item.symbol ?? ''}`
    if (!unique.has(key)) {
      unique.set(key, {
        rule: item.rule,
        file: item.file,
        ...(item.symbol ? { symbol: item.symbol } : {}),
        reason: '首批登记：整改进行中',
        plan: '按 docs/features/frontend-layering 逐包迁移到 shared + backend + useService'
      })
    }
  }
  const exceptions = [...unique.values()].sort((a, b) =>
    `${a.file}${a.rule}${a.symbol ?? ''}` < `${b.file}${b.rule}${b.symbol ?? ''}` ? -1 : 1
  )
  writeFileSync(join(here, BASELINE_FILE), `${JSON.stringify({ exceptions }, null, 2)}\n`)
  console.log(`[frontend-architecture] 已登记 ${exceptions.length} 条例外到 ${BASELINE_FILE}`)
  process.exit(0)
}

const { violations, stale } = splitByBaseline(findings, baseline.exceptions)

if (json) {
  console.log(JSON.stringify({ total: findings.length, violations, stale }, null, 2))
  process.exit(violations.length ? 1 : 0)
}

if (stale.length) {
  console.error(`[frontend-architecture] 例外台账有 ${stale.length} 条已失效（对应代码已合规或已删除），请删除：`)
  for (const item of stale) console.error(`  - ${item.rule} ${item.file} ${item.symbol ?? ''}`)
}

if (violations.length) {
  console.error(`[frontend-architecture] 不合格 ${violations.length} 项（共检出 ${findings.length} 项）：`)
  let currentFile = ''
  for (const item of violations.sort((a, b) => `${a.file}:${a.line ?? 0}`.localeCompare(`${b.file}:${b.line ?? 0}`))) {
    if (item.file !== currentFile) {
      currentFile = item.file
      console.error(`\n  ${item.file}`)
    }
    console.error(`    ${item.line ?? '-'}  [${item.rule}] ${item.message}`)
  }
  process.exit(1)
}

console.log(
  `[frontend-architecture] 通过：页面无类型/模型声明、无直连传输层；` +
    `功能包的服务契约在 shared、HTTP 默认实现在 backend（本次检查 ${findings.length} 项，例外台账 ${baseline.exceptions.length} 条）。`
)
