#!/usr/bin/env node
/**
 * 第二批 108 条图元的独立复核（不连库、不生成迁移）。
 *
 * 与 `merge-symbol-batch2.mjs --check` 的分工：那条判「编译产物与合并产物是否过期」，
 * 这条判「合并产物本身自洽」—— 顺序是否就是 `batch2-plan.json`、名字是否与清单一致、
 * 每条是否过得了生产侧 `validateSymbolDefinition`、与批 1 有没有撞 code、
 * 以及 `artifacts/symbols-batch2/` 下的验收证据是否齐。
 *
 * 两层判据：**夹具层**（顺序/名称/校验器/撞码）永远跑，干净检出也必须能过；
 * **证据层**（像素联系表、生产接口比对、Kotlin 日志）只在 `artifacts/symbols-batch2/` 存在时判——
 * 那些是运行产物、本来就不入库（`*.log` 被 .gitignore 忽略），在干净检出里报「缺证据」只会变成噪音，
 * 让人误以为夹具坏了。缺证据时输出 `evidence: "skipped"` 明确写出来，不假装验过。
 *
 * 用法（仓库根）：`node studio/scripts/scada-symbols/audit-batch2-fixture.mjs`
 * EXIT 0 = 全绿；1 = 有问题，问题逐条打印在 `problems` 里。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateSymbolDefinition } from '../../packages/common/canvas-kernel/src/catalog/catalog.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (relative) => JSON.parse(fs.readFileSync(path.join(repoRoot, relative), 'utf8'))
const listOf = (value) => (Array.isArray(value) ? value : value.symbols)

const groups = ['machines', 'vessels', 'valves', 'pipes', 'instruments', 'treatment']
const batch2 = listOf(read('studio/packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols-batch2.json'))
const batch1 = listOf(read('studio/packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json'))
const plan = read('studio/scripts/scada-symbols/batch2-plan.json')
const artifacts = path.join(repoRoot, 'artifacts/symbols-batch2')
// 运行产物目录不在版本库里：存在才判证据层，不存在就把这一层标成 skipped。
const hasArtifacts = fs.existsSync(artifacts)
const problems = []

// 1) 顺序与名称必须就是清单（清单顺序即资产 id 顺序，重排等于改身份）
const planEntries = groups.flatMap((group) => plan[group].map(([code, name]) => ({ group, code, name })))
const planOrderMatches = planEntries.map((entry) => entry.code).join(',') === batch2.map((item) => item.code).join(',')
if (!planOrderMatches) problems.push('fixture 顺序与 batch2-plan.json 的展开顺序不一致')
for (const { group, code, name } of planEntries) {
  const item = batch2.find((candidate) => candidate.code === code)
  if (!item) {
    problems.push(`清单里的 ${code} 不在 fixture 里`)
    continue
  }
  if (item.name !== name) problems.push(`${code} 的名称与清单不一致：${item.name} / ${name}`)
  if (item.category !== group) problems.push(`${code} 的分类 ${item.category} 不属于 ${group}`)
}

// 2) 逐条过生产侧校验器（真判据，不是自己再写一套规则）
let passedProductionValidator = 0
for (const item of batch2) {
  try {
    validateSymbolDefinition(item)
    passedProductionValidator += 1
  } catch (error) {
    problems.push(`${item.code} 过不了 validateSymbolDefinition：${error.message}`)
  }
}

// 3) code 唯一且不与批 1 撞
const codes = batch2.map((item) => item.code)
if (new Set(codes).size !== codes.length) problems.push('批 2 内部 code 有重复')
const batch1Codes = new Set(batch1.map((item) => item.code))
const collidesWithBatch1 = codes.filter((code) => batch1Codes.has(code))
if (collidesWithBatch1.length) problems.push(`与批 1 撞 code：${collidesWithBatch1.slice(0, 5).join(', ')}`)

// 4) 编译报告与 fixture 对得上（报告是像素验收的产物，对不上说明验收跑的不是这份）
let compile = null
try {
  compile = read('artifacts/symbols-batch2/compile-report.json')
} catch {
  if (hasArtifacts) problems.push('缺 artifacts/symbols-batch2/compile-report.json')
}
const parts = batch2.reduce((total, item) => total + item.parts.length, 0)
if (compile) {
  const reportedParts = groups.reduce((total, group) => total + compile.groups[group].parts, 0)
  const reportedCount = groups.reduce((total, group) => total + compile.groups[group].count, 0)
  if (reportedParts !== parts) problems.push(`compile-report 部件合计 ${reportedParts} ≠ fixture ${parts}`)
  if (reportedCount !== batch2.length) problems.push(`compile-report 条数 ${reportedCount} ≠ fixture ${batch2.length}`)
  if ((compile.problems ?? []).length) problems.push('compile-report 里 problems 非空')
}

// 5) 验收证据要齐（缺一份就等于某条结论没有出处）
const evidence = [
  'api-parity-20261118.json',
  'compile-report.json',
  'fixture-audit-20261118.json',
  'kotlin-test-iot-scada-20261118.log',
  'live-workshop.png',
  'live-workshop-2.png',
  'live-workshop-top.png',
  'live-workshop-mid.png',
  'live-workshop-bottom.png',
  'live-workshop-cards.json',
  ...groups.map((group) => `${group}.png`),
]
// 证据层只在产物目录存在时判（见文件头注释）。
const missingEvidence = hasArtifacts
  ? evidence.filter((name) => !fs.existsSync(path.join(artifacts, name)))
  : []
for (const name of missingEvidence) problems.push(`缺验收证据 artifacts/symbols-batch2/${name}`)
let apiParity = null
try {
  apiParity = read('artifacts/symbols-batch2/api-parity-20261118.json')
} catch {
  /* 已在上面记过缺文件 */
}
if (apiParity && apiParity.verdict !== 'PASS') problems.push('api-parity 的结论不是 PASS')

const report = {
  symbols: batch2.length,
  byCategory: Object.fromEntries(groups.map((group) => [group, batch2.filter((item) => item.category === group).length])),
  parts,
  equipmentTypes: batch2.filter((item) => item.equipmentType).length,
  passedProductionValidator,
  distinctCodes: new Set(codes).size,
  collidesWithBatch1: collidesWithBatch1.length,
  planOrderMatches,
  evidenceType: hasArtifacts ? (missingEvidence.length === 0 ? 'checked' : 'missing') : 'skipped',
  evidenceFiles: hasArtifacts ? evidence.length - missingEvidence.length : 0,
  problems,
  verdict: problems.length === 0 ? 'PASS' : 'FAIL',
}
console.log(JSON.stringify(report, null, 2))
process.exit(problems.length === 0 ? 0 : 1)
