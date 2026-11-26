#!/usr/bin/env node
/**
 * `audit-symbol-library.mjs` 的负样本自证：证明每条判据**真的会红**。
 *
 * 为什么必须有这一条：一条永远绿的判定和没有判定等价，而它还会让人误以为有保障
 * （本仓纪律：新断言要跑一次负样本，确认会红；负样本本身也可能是假的，所以这里连
 * 「该红哪一条」都钉死 —— 判定必须点名期望的 rule，多红或少红都算失败）。
 *
 * 做法：在临时目录里造一份**故意画错**的夹具，用 `SYMBOL_FIXTURE_DIR` 指过去再跑体检脚本，
 * 断言它的 findings 里恰好出现期望的 rule。真夹具一个字节都不动。
 *
 * 用法（仓库根，本机可跑）：node studio/scripts/scada-symbols/audit-symbol-library-selftest.mjs
 * 退出码：0 每条判据都按预期变红 / 1 有判据没红（或红了别的）。
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const AUDIT = resolve(here, 'audit-symbol-library.mjs')
const FIXTURE = resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/fixtures/industrial-symbols.json')

const { readFileSync } = await import('node:fs')
const source = JSON.parse(readFileSync(FIXTURE, 'utf8'))
const base = JSON.parse(JSON.stringify(source.find((symbol) => symbol.code === 'ph-meter')))
const clone = () => JSON.parse(JSON.stringify(base))

const cases = []
/** 期望：该 rule 必须被点名。`note` 说明这条负样本在演什么。 */
function expect(rule, symbol, note) {
  cases.push({ rule, symbol, note })
}

// ① 几何画出画布：圆扩到 x=-30（纯几何就越界，与描边无关）
const geometryOut = clone()
geometryOut.code = 'neg-geometry-bounds'
geometryOut.name = '负样本-几何越界'
geometryOut.parts[0].d = 'M 104 60 A 40 40 0 1 1 -30 60 A 40 40 0 1 1 104 60 Z'

// ② 条内重复部件：唯一 id，但 d/配色/线宽与 ring 全同（否则协议校验器先拦下）
const partDup = clone()
partDup.code = 'neg-part-dup'
partDup.name = '负样本-重复部件'
partDup.parts[3] = {
  id: 'ring-dup',
  d: partDup.parts[1].d,
  fill: partDup.parts[1].fill,
  stroke: partDup.parts[1].stroke,
  strokeWidth: partDup.parts[1].strokeWidth
}

// ③ 位号基线漂移：同壳体、位号不同、但 y 与对子不一致
const baselineDrift = clone()
baselineDrift.code = 'neg-baseline'
baselineDrift.name = '负样本-基线漂移'
baselineDrift.parts[2].text = 'DO'
baselineDrift.parts[2].y = 99

// ④ 真抄图：两份完全相同（几何 + 位号都同）
const copyA = clone()
copyA.code = 'neg-copy-a'
copyA.name = '负样本-抄图A'
const copyB = clone()
copyB.code = 'neg-copy-b'
copyB.name = '负样本-抄图B'

// ⑤ 撞 code
const codeDup = clone()
codeDup.code = 'neg-copy-a'
codeDup.name = '负样本-撞码'

// ⑥ 缺名称
const noName = clone()
noName.code = 'neg-no-name'
delete noName.name

// ⑦ 同分类同名（不同 geometry，所以不是抄图判据能抓到的）
const nameDupA = clone()
nameDupA.code = 'neg-name-a'
nameDupA.name = '负样本-重名设备'
const nameDupB = clone()
nameDupB.code = 'neg-name-b'
nameDupB.name = '负样本-重名设备'
nameDupB.parts = [
  { id: 'tank', d: 'M 20 30 H 108 V 100 H 20 Z', fill: 'body', stroke: 'outline', strokeWidth: 3 }
]

expect('geometry-bounds', geometryOut, '纯几何画出画布必须红（描边不算，见下）')
expect('part-dup', partDup, '条内同 d/同配色/同线宽必须红')
expect('text-baseline-drift', baselineDrift, '同壳体位号基线不一致必须红')
expect('geometry-dup', copyB, '几何与位号都相同的两条必须红')
expect('code-dup', codeDup, '撞 code 必须红')
expect('name', noName, '缺名称必须红')
expect('name-dup', nameDupB, '同分类同名必须红（工坊里两张卡片无法区分）')

const dir = mkdtempSync(resolve(tmpdir(), 'symbol-audit-neg-'))
const outDir = mkdtempSync(resolve(tmpdir(), 'symbol-audit-neg-out-'))
writeFileSync(
  resolve(dir, 'industrial-symbols.json'),
  JSON.stringify([geometryOut, partDup, baselineDrift, copyA, copyB, codeDup, noName, nameDupA, nameDupB], null, 1)
)

let output = ''
let exitCode = 0
try {
  output = execFileSync(process.execPath, [AUDIT], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SYMBOL_FIXTURE_DIR: dir, SYMBOL_OUT_DIR: outDir }
  })
} catch (error) {
  exitCode = error.status ?? 1
  output = `${error.stdout ?? ''}${error.stderr ?? ''}`
}

const problems = []
if (exitCode !== 1) problems.push(`自证脚本必须 EXIT 1（拿到 ${exitCode}）`)
// 只认「本脚本故意造出来的」那几条：别的红说明判据互相串味
const reported = new Set([...output.matchAll(/✗ \S+ \[([a-z-]+)\]/g)].map((match) => match[1]))
for (const testCase of cases) {
  if (!reported.has(testCase.rule)) problems.push(`判据 ${testCase.rule} 没红（${testCase.note}）`)
}

// 描边外溢的反向自证：几何全在界内、只有粗描边探出去 ⇒ 只记 bleed，不许红。
// 这是整套判据里最容易写错的一条（把「描边中线外扩」当成「几何越界」就会造出白名单），
// 所以正反两个方向都要有样本。
const cleanBleed = clone()
cleanBleed.code = 'neg-bleed-ok'
cleanBleed.name = '负样本-描边外溢'
// 几何严格在画布内（2…126），但 12px 描边居中画 ⇒ 墨迹到 -4…132，只有描边探出去
cleanBleed.parts = [
  { id: 'frame', d: 'M 2 2 H 126 V 126 H 2 Z', fill: 'none', stroke: 'outline', strokeWidth: 12 }
]
const bleedDir = mkdtempSync(resolve(tmpdir(), 'symbol-audit-bleed-'))
writeFileSync(resolve(bleedDir, 'industrial-symbols.json'), JSON.stringify([cleanBleed], null, 1))
let bleedOutput = ''
let bleedExit = 0
try {
  bleedOutput = execFileSync(process.execPath, [AUDIT], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SYMBOL_FIXTURE_DIR: bleedDir, SYMBOL_OUT_DIR: outDir }
  })
} catch (error) {
  bleedExit = error.status ?? 1
  bleedOutput = `${error.stdout ?? ''}${error.stderr ?? ''}`
}
const summaryOf = (text) => {
  const line = text.trim().split('\n').filter((entry) => entry.startsWith('{"total"')).pop()
  return line ? JSON.parse(line) : null
}
const bleedSummary = summaryOf(bleedOutput)
if (bleedExit !== 0) problems.push(`描边外溢（几何在界内）必须 EXIT 0，实际 ${bleedExit}`)
if (!bleedSummary) problems.push('描边外溢样本没有可解析的汇总行')
else {
  if (bleedSummary.problems !== 0) problems.push(`描边外溢样本必须 problems=0，实际 ${bleedSummary.problems}`)
  if (bleedSummary.strokeBleed < 1) problems.push('描边外溢样本必须记进 strokeBleed（说明判定根本没量到描边）')
}

const summary = summaryOf(output)
console.log(
  JSON.stringify({
    expectedRules: cases.map((testCase) => testCase.rule),
    reportedRules: [...reported].sort(),
    negativeVerdict: summary?.verdict ?? null,
    negativeProblems: summary?.problems ?? null,
    bleedOnlyOk: bleedExit === 0 && bleedSummary?.strokeBleed >= 1,
    problems,
    verdict: problems.length ? 'FAIL' : 'PASS'
  })
)
if (problems.length) {
  for (const problem of problems) console.error(`  ✗ ${problem}`)
  process.exit(1)
}
