#!/usr/bin/env node
/**
 * 某一批图元的独立复核（不连库、不生成迁移）。批次由 `--batch N` 决定（默认 3）。
 *
 * 与 `merge-symbol-batch.mjs --check` 的分工：那条判「编译产物与合并产物是否过期」，
 * 这条判「合并产物本身自洽」—— 顺序是否就是该批清单、名字是否与清单一致、
 * 每条是否过得了生产侧 `validateSymbolDefinition`、与批 1 有没有撞 code、
 * 以及 `artifacts/symbols-batch2/` 下的验收证据是否齐。
 *
 * 两层判据：**夹具层**（顺序/名称/校验器/撞码）永远跑，干净检出也必须能过；
 * **证据层**（像素联系表、生产接口比对、Kotlin 日志）只在 `artifacts/symbols-batch<N>/` 存在时判——
 * 那些是运行产物、本来就不入库（`*.log` 被 .gitignore 忽略），在干净检出里报「缺证据」只会变成噪音，
 * 让人误以为夹具坏了。缺证据时输出 `evidence: "skipped"` 明确写出来，不假装验过。
 *
 * 用法（仓库根）：`node studio/scripts/scada-symbols/audit-batch-fixture.mjs --batch 3`
 * EXIT 0 = 全绿；1 = 有问题，问题逐条打印在 `problems` 里。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateSymbolDefinition } from '../../packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (relative) => JSON.parse(fs.readFileSync(path.join(repoRoot, relative), 'utf8'))
const listOf = (value) => (Array.isArray(value) ? value : value.symbols)

const groups = ['machines', 'vessels', 'valves', 'pipes', 'instruments', 'treatment']

/** 批次号：`--batch N` / `--batch=N`，默认 3。 */
const batchArg = (() => {
  const args = process.argv.slice(2)
  const at = args.indexOf('--batch')
  if (at >= 0 && args[at + 1]) return Number(args[at + 1])
  const inline = args.find((arg) => arg.startsWith('--batch='))
  return inline ? Number(inline.slice('--batch='.length)) : 3
})()
if (!Number.isInteger(batchArg) || batchArg < 2) {
  console.error('--batch 需要一个 ≥2 的整数批次号（批 1 没有 SVG 源与清单）')
  process.exit(2)
}
const BATCH = `batch${batchArg}`
const FIXTURES = 'studio/packages/common/components/canvas-kernel/frontend/catalog/fixtures'

const batch2 = listOf(read(`${FIXTURES}/industrial-symbols-${BATCH}.json`))
/** 其它已上线批次的 code：本批与之撞码会让迁移的幂等守卫静默丢掉新图元。 */
const earlier = fs
  .readdirSync(path.join(repoRoot, FIXTURES))
  .filter((file) => /^industrial-symbols(-batch\d+)?\.json$/.test(file))
  .filter((file) => file !== `industrial-symbols-${BATCH}.json`)
  .sort()
  .flatMap((file) => listOf(read(`${FIXTURES}/${file}`)))
const plan = read(`studio/scripts/scada-symbols/${BATCH}-plan.json`)
const artifacts = path.join(repoRoot, `artifacts/symbols-${BATCH}`)
// 运行产物目录不在版本库里：存在才判证据层，不存在就把这一层标成 skipped。
const hasArtifacts = fs.existsSync(artifacts)
const problems = []

// 1) 顺序与名称必须就是清单（清单顺序即资产 id 顺序，重排等于改身份）
const planEntries = groups.flatMap((group) => plan[group].map(([code, name]) => ({ group, code, name })))
const planOrderMatches = planEntries.map((entry) => entry.code).join(',') === batch2.map((item) => item.code).join(',')
if (!planOrderMatches) problems.push(`fixture 顺序与 ${BATCH}-plan.json 的展开顺序不一致`)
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
if (new Set(codes).size !== codes.length) problems.push(`${BATCH} 内部 code 有重复`)
const earlierCodes = new Set(earlier.map((item) => item.code))
const collidesWithBatch1 = codes.filter((code) => earlierCodes.has(code))
if (collidesWithBatch1.length) problems.push(`与已上线批次撞 code：${collidesWithBatch1.slice(0, 5).join(', ')}`)

// 4) 编译报告与 fixture 对得上（报告是像素验收的产物，对不上说明验收跑的不是这份）
let compile = null
try {
  compile = read(`artifacts/symbols-${BATCH}/compile-report.json`)
} catch {
  if (hasArtifacts) problems.push(`缺 artifacts/symbols-${BATCH}/compile-report.json`)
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
  'compile-report.json',
  ...groups.map((group) => `${group}.png`),
]
// 证据层只在产物目录存在时判（见文件头注释）。
const missingEvidence = hasArtifacts
  ? evidence.filter((name) => !fs.existsSync(path.join(artifacts, name)))
  : []
for (const name of missingEvidence) problems.push(`缺验收证据 artifacts/symbols-${BATCH}/${name}`)

/**
 * 生产接口比对与公网取证是本批独有的运行产物（日期不同、字段不同），
 * 只做「存在就必须 PASS」的软校验：文件不在不影响夹具层结论。
 */
const softEvidence = [
  { pattern: /^api-parity-\d{8}\.json$/, verdict: (value) => value.verdict === 'PASS' },
  // 公网图元工坊的卡片快照：`{ total, byCategory, items }`，只要采到卡片且总数与分类自洽。
  {
    pattern: /^live-workshop-cards\.json$/,
    verdict: (value) =>
      Array.isArray(value.items) &&
      value.items.length > 0 &&
      value.total === value.items.length
  }
]
const softFindings = []
if (hasArtifacts) {
  for (const { pattern, verdict } of softEvidence) {
    const name = fs.readdirSync(artifacts).find((file) => pattern.test(file))
    if (!name) continue
    const value = read(`artifacts/symbols-${BATCH}/${name}`)
    softFindings.push({ name, ok: verdict(value) })
    if (!verdict(value)) problems.push(`${name} 存在但结论不是通过`)
  }
}

const report = {
  symbols: batch2.length,
  byCategory: Object.fromEntries(groups.map((group) => [group, batch2.filter((item) => item.category === group).length])),
  parts,
  equipmentTypes: batch2.filter((item) => item.equipmentType).length,
  passedProductionValidator,
  distinctCodes: new Set(codes).size,
  collidesWithBatch1: collidesWithBatch1.length,
  planOrderMatches,
  batch: BATCH,
  evidenceType: hasArtifacts ? (missingEvidence.length === 0 ? 'checked' : 'missing') : 'skipped',
  softEvidence: softFindings,
  evidenceFiles: hasArtifacts ? evidence.length - missingEvidence.length : 0,
  problems,
  verdict: problems.length === 0 ? 'PASS' : 'FAIL',
}
console.log(JSON.stringify(report, null, 2))
process.exit(problems.length === 0 ? 0 : 1)
