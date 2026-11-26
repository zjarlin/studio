#!/usr/bin/env node
/**
 * 修订批次校验的负样本自证：证明 `verifyRevisionText` / `revisionRows` /
 * `revisionCoverageProblems` 的每条判据**真的会红**，而且红的是期望的那一条。
 *
 * 为什么必须有这一条：修订批次的安全性全押在几个 `WHERE` 守卫上（`revision = 1`、
 * `base_content` 比对、历史不重复写）。这些守卫「看起来在」，和「删掉就报红」之间差着
 * 一整个负样本 —— 没有负样本，删守卫的人和写守卫的人都看到全绿。
 *
 * 纪律（与 `audit-symbol-library-selftest.mjs` 同一套）：
 *   - 每条负样本都**声明期望**（命中哪条判据、共几条），多红少红都算失败；
 *     只断言「有红」会把「红错了地方」当成通过。
 *   - 真迁移文件、真夹具一个字节都不动：文本变体在内存里改，夹具变体在深拷贝上改。
 *   - 先跑一次**正样本**（未修改）必须零问题，否则后面的「变红」证明不了任何事。
 *
 * 用法（仓库根，本机可跑，不连库、不装依赖）：
 *   node studio/scripts/scada-symbols/check-revision-migrations-selftest.mjs
 * 退出码：0 每条判据都按预期变红 / 1 有判据没红（或红了别的）。
 */
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ASSET_ID_BASE,
  REVISION_BATCHES,
  SEED_BATCHES,
  revisionRows,
  verifyRevisionText
} from './seed-format.mjs'
import { revisionCoverageProblems } from './known-issues.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')
// 新布局：PostgreSQL 与 SQLite 各一个根（`migrations/{postgres,sqlite}/<lib 之后的原路径>`），
// 不再是 `<模块>/src/main/resources/db/migration{,-sqlite}` 两个子目录。
const postgresDir = resolve(studioRoot, 'migrations/postgres/biz/iot/iot-scada')
const sqliteDir = resolve(studioRoot, 'migrations/sqlite/biz/iot/iot-scada')

const batch = REVISION_BATCHES[0]
const files = [
  {
    label: 'PostgreSQL',
    path: resolve(postgresDir, batch.migration),
    quote: 'dollar'
  },
  {
    label: 'SQLite',
    path: resolve(sqliteDir, batch.migration),
    quote: 'single'
  }
]

/** 真夹具（只读）：修订的基点就是它，所有文本变体都对着这一份派生期望。 */
const fixtureById = new Map()
for (const seed of SEED_BATCHES) {
  fixtureById.set(seed.id, JSON.parse(readFileSync(resolve(studioRoot, seed.fixture), 'utf8')))
}

const problems = []
const check = (ok, message) => {
  if (!ok) problems.push(message)
}

// ── 0) 正样本：真产物必须零问题（否则后面所有「变红」都没有意义） ──────────
const originals = new Map()
for (const file of files) {
  const text = readFileSync(file.path, 'utf8')
  originals.set(file.label, text)
  const reported = verifyRevisionText(text, file.quote, batch, fixtureById)
  check(
    reported.length === 0,
    `正样本不该有问题（${file.label}）：${reported.join(' / ')}`
  )
}

/**
 * 一条负样本：对某一份（或两份）产物做文本替换，断言恰好命中期望的判据。
 *
 * `expect` 的每一项都是一条问题的**特征片段**（子串）；条数与内容都钉死，
 * 因为「多红一条」通常意味着判据之间串味（比如把「内容不一致」误报成「基点过期」）。
 */
const cases = []
function expect({ label, apply, targets = files, expect: expected, note }) {
  cases.push({ label, apply, targets, expected, note })
}

expect({
  label: 'content-hand-edited',
  note: '有人手改迁移里的 content（不跑生成器）',
  apply: (text) => text.replace('"y":68', '"y":69'),
  expect: ['content 与复算不一致']
})

expect({
  label: 'base-content-hand-edited',
  note: '有人手改 base_content，伪装成「基点就是你写的这版」',
  // base_content 里是冻结夹具原文（y=67），把它改成 68 就等于伪造基点
  apply: (text) => text.replace('"y":67', '"y":68'),
  expect: ['base_content 与冻结夹具不一致']
})

expect({
  label: 'digest-hand-edited',
  note: '摘要与内容对不上（改了内容忘了重算摘要）',
  apply: (text) => text.replace('3ec9e79a698a6acf', '0000000000000000'),
  expect: ['的 digest 不一致']
})

expect({
  label: 'history-id-hand-edited',
  note: '历史 id 被写成别的段（跨批撞主键的常见来源）',
  apply: (text) => text.replace('681511170000009001', '681511170000009007'),
  expect: ['的 historyId 不一致']
})

expect({
  label: 'rename-reverted',
  note: '改名被回退（修订等于没做，但没人察觉）',
  apply: (text) => text.replace('多盘式叠螺脱水机', '叠螺脱水机'),
  expect: ['multi-disc-screw-press 的 name 不一致']
})

expect({
  label: 'revision-where-guard-removed',
  note: '删掉 `AND revision = 1`，等于把「业务改过的行」一起覆盖',
  apply: (text) => text.replace(/AND revision = 1/g, ''),
  expect: ['缺少「只改未改动过的行」的守卫']
})

expect({
  label: 'history-guard-removed',
  note: '删掉历史守卫，重跑会撞历史主键 / 重复记账',
  apply: (text) => text.replace(/ON CONFLICT DO NOTHING/g, '').replace(/WHERE NOT EXISTS \(\s*SELECT 1 FROM iot_scada_asset_change history/g, 'WHERE 1 = 1 AND ('),
  expect: ['缺少「修订历史不重复写」的守卫']
})

expect({
  label: 'row-dropped',
  note: '少写一条修订（迁移只修了一半）',
  // 删掉第二条修订行：从 `(1, 'multi-disc-screw-press'` 起到该行结尾
  apply: (text) => text.replace(/\(1, 'multi-disc-screw-press'[\s\S]*?\),\n/, '').replace(/\(1, 'multi-disc-screw-press'[\s\S]*?\)\n(?=\s*)/, ''),
  expect: ['解析到 1 条修订，声明是 2 条']
})

for (const testCase of cases) {
  for (const file of testCase.targets) {
    const original = originals.get(file.label)
    const mutated = testCase.apply(original)
    const where = `${testCase.label}/${file.label}`
    if (mutated === original) {
      problems.push(`${where}: 负样本没有真正改到产物（替换串不存在）—— 这条自证本身是假的`)
      continue
    }
    let reported
    try {
      reported = verifyRevisionText(mutated, file.quote, batch, fixtureById)
    } catch (error) {
      problems.push(`${where}: 期望返回问题列表，实际抛错（${error.message}）`)
      continue
    }
    const remaining = [...reported]
    for (const fragment of testCase.expected) {
      const at = remaining.findIndex((problem) => problem.includes(fragment))
      if (at < 0) problems.push(`${where}: 缺少期望判据「${fragment}」（${testCase.note}）实际：${reported.join(' / ') || '全绿'}`)
      else remaining.splice(at, 1)
    }
    for (const extra of remaining) problems.push(`${where}: 多红了「${extra}」（${testCase.note}）`)
  }
}

// ── 1) 夹具被改 ⇒ 基点过期（`revisionRows` 必须抛错，而不是默默算出新期望） ──
{
  const tampered = new Map()
  for (const [id, symbols] of fixtureById) tampered.set(id, JSON.parse(JSON.stringify(symbols)))
  const batch1 = tampered.get(1)
  const orp = batch1.find((symbol) => symbol.code === 'orp-meter')
  orp.parts.find((part) => part.id === 'name').y = 69
  let threw = null
  try {
    revisionRows(batch, tampered)
  } catch (error) {
    threw = error
  }
  check(threw !== null, '夹具被改后 revisionRows 必须抛错（否则「基点过期」只停在注释里）')
  if (threw) {
    // 只改 y 不改字节数（651 仍是 651），所以报错里出现的是摘要变化而不是字节变化。
    // 期望里写死「字节」会让这条自证永远红 —— 负样本的期望必须对着真实行为写。
    for (const fragment of ['基点与冻结夹具不符', '摘要']) {
      check(threw.message.includes(fragment), `基点过期报错缺少「${fragment}」：${threw.message}`)
    }
  }
}

// ── 2) 身份段：修订历史 id 落进资产区间 ⇒ 必须点名是哪一批 ────────────────
{
  const insideBatch1 = ASSET_ID_BASE + 4n // 批 1 区间内（…001–…508），且仍是奇数
  // 迁移里的历史 id 也一起改成这一段的说法 —— 否则「行内 historyId 与我给的 idBase 不符」
  // 会先红一遍，身份段那条警告被淹没，就看不出到底哪条判据在工作。
  const text = originals
    .get('PostgreSQL')
    .replace('681511170000009001', String(insideBatch1))
    .replace('681511170000009003', String(insideBatch1 + 2n))
  const reported = verifyRevisionText(text, 'dollar', batch, fixtureById, { idBase: insideBatch1 })
  const expected = `修订历史 id 起点 ${insideBatch1} 落在第 1 批的身份区间里`
  check(reported.includes(expected), `历史 id 落进批 1 区间必须点名（实际：${reported.join(' / ') || '全绿'}）`)
  check(
    reported.length === 1,
    `身份段负样本只该红一条，实际 ${reported.length} 条：${reported.join(' / ')}`
  )
}

// ── 3) 台账 ↔ 修订批次对账的三个方向 ─────────────────────────────────────
{
  const clean = revisionCoverageProblems(
    [
      { where: 'batch1/orp-meter', rule: 'text-baseline-drift', revision: { code: 'orp-meter' } },
      { where: 'batch4/multi-disc-screw-press', rule: 'name-dup', revision: { code: 'multi-disc-screw-press' } }
    ],
    REVISION_BATCHES
  )
  check(clean.length === 0, `台账正样本不该有问题：${clean.map((p) => p.rule).join(' / ')}`)

  const coverage = [
    {
      label: 'revision-missing',
      note: '台账声称已修，修订表里没有这条图元',
      ledger: [
        { where: 'batch1/orp-meter', rule: 'text-baseline-drift', revision: { code: 'orp-meter' } },
        { where: 'batch4/multi-disc-screw-press', rule: 'name-dup', revision: { code: 'multi-disc-screw-press' } },
        { where: 'batch2/ghost', rule: 'part-dup', revision: { code: 'ghost-symbol' } }
      ],
      batches: REVISION_BATCHES
    },
    {
      label: 'revision-rule-mismatch',
      note: '台账把缺陷归类成别的规则（修的和说的是两件事）',
      ledger: [
        { where: 'batch1/orp-meter', rule: 'name-dup', revision: { code: 'orp-meter' } },
        { where: 'batch4/multi-disc-screw-press', rule: 'name-dup', revision: { code: 'multi-disc-screw-press' } }
      ],
      batches: REVISION_BATCHES
    },
    {
      label: 'revision-unlogged',
      note: '有人偷偷改图元却没登记台账（追溯链断掉）',
      ledger: [{ where: 'batch1/orp-meter', rule: 'text-baseline-drift', revision: { code: 'orp-meter' } }],
      batches: REVISION_BATCHES
    }
  ]
  for (const testCase of coverage) {
    const reported = revisionCoverageProblems(testCase.ledger, testCase.batches)
    const remaining = [...reported]
    const at = remaining.findIndex((problem) => problem.rule === testCase.label)
    if (at < 0) {
      problems.push(`对账 ${testCase.label} 没红（${testCase.note}）实际：${reported.map((p) => p.rule).join(' / ') || '全绿'}`)
    } else remaining.splice(at, 1)
    for (const extra of remaining) problems.push(`对账 ${testCase.label} 多红了 ${extra.rule}：${extra.message}`)
  }
}

const summary = {
  positiveControl: 'zero-problems',
  negativeCases: cases.map((testCase) => testCase.label),
  files: files.map((file) => relative(repoRoot, file.path)),
  problems,
  verdict: problems.length ? 'FAIL' : 'PASS'
}
console.log(JSON.stringify(summary))
if (problems.length) {
  for (const problem of problems) console.error(`  ✗ ${problem}`)
  process.exit(1)
}
