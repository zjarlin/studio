// `scripts/lib/agents-budget.mjs` 与「项目指令预算」门禁的单元测试（studio 侧）。
//
// 与宿主 `scripts/tests/agents-budget.test.mjs` 同源：判据只有一份实现，两个入口各挂一次用例，
// 是为了 **studio 单独检出**时也有门禁与回归，而不是只在宿主里有效。
//
// 为什么这段判据值得测：它守的是**别人读不到**的东西。
// Codex 按 `project_doc_max_bytes`（默认 32768）沿 AGENTS.md 链累加，超出部分从尾部丢弃且
// **不报错**；于是叶子包的约定消失得毫无症状 —— Agent 读了 AGENTS.md，却在那个包里违反了
// 它自己的规则，而 typecheck / 构建 / 其余门禁全绿。2026-12-05 实测 45 个 cwd 里 44 个超限，
// 最大的合并 96858B（只有 32768B 进上下文）。
//
// 因此这里钉四件事：
//   1. 链的算法（逐级累加、studio 是独立根、不叠加宿主根）；
//   2. 依赖与构建产物目录不参与（否则 `node_modules` 里的 AGENTS.md 会污染结果）；
//   3. 超预算与余量不足**都要红**，且各有独立计数；
//   4. `--budget` / `--headroom` 真的生效 —— 只会 exit 0 的门禁等于没有门禁。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_BUDGET, MIN_HEADROOM, chainOf, collectAgentDirs, evaluate } from '../lib/agents-budget.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const gate = join(studioRoot, 'scripts/check-agents-budget.mjs')

/** 造一棵夹具树：`{ 相对目录: AGENTS.md 字节数 }`；值是 `null` 表示只建目录、不放文件。 */
function fixture(spec) {
  const root = mkdtempSync(join(tmpdir(), 'agents-budget-'))
  for (const [dir, bytes] of Object.entries(spec)) {
    const target = join(root, dir)
    mkdirSync(target, { recursive: true })
    if (bytes === null) continue
    writeFileSync(join(target, 'AGENTS.md'), 'x'.repeat(bytes))
  }
  return root
}

test('collectAgentDirs：只收含 AGENTS.md 的目录，跳过 node_modules 与构建产物', () => {
  const root = fixture({
    '': 10,
    ui: 10,
    'ui/src/deep': null,
    'node_modules/some-pkg': 10,
    studio: 10,
    'studio/packages/x': 10,
    dist: 10,
    'backend-ts/generated': 10
  })
  try {
    const dirs = collectAgentDirs(root).map((d) => d.slice(root.length).replace(/^\//, ''))
    assert.deepEqual(dirs.sort(), ['', 'studio', 'studio/packages/x', 'ui'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('chainOf：从根逐级累加，缺文件的层级跳过', () => {
  const root = fixture({ '': 10, 'a/b': 10 })
  try {
    // a 本身没有 AGENTS.md，链是 root → a/b，两级。
    assert.deepEqual(chainOf(root, join(root, 'a', 'b')), [root, join(root, 'a', 'b')])
    assert.deepEqual(chainOf(root, root), [root])
    // 不在根之下的目录返回空数组，调用方据此跳过。
    assert.deepEqual(chainOf(root, '/tmp'), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('evaluate：studio 是独立根，包级文件不叠加宿主根', () => {
  const root = fixture({ '': 400, ui: 300, studio: 200, 'studio/packages/x': 100 })
  try {
    const result = evaluate({ roots: [root, join(root, 'studio')], scan: [root] })
    const byCwd = Object.fromEntries(result.rows.map((r) => [r.cwd, r]))
    assert.equal(byCwd['.'].total, 400)
    assert.equal(byCwd.ui.total, 700) // 400 + 300
    assert.equal(byCwd.studio.total, 200) // 独立根，不含 400
    assert.equal(byCwd['studio/packages/x'].total, 300) // 200 + 100
    assert.equal(byCwd['studio/packages/x'].root, 'studio')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('evaluate：超预算进 over，余量不足进 tight，两者不重叠', () => {
  const root = fixture({ '': 600, ui: 300, 'studio/packages/y': 450 })
  try {
    // 链：root 600 / ui 600+300=900 / studio/packages/y 600+450=1050
    const result = evaluate({ roots: [root], budget: 1200, minHeadroom: 200 })
    assert.deepEqual(result.over.map((r) => r.cwd), [])
    // 余量：root 600、ui 300、studio/packages/y 150 < 200
    assert.deepEqual(result.tight.map((r) => r.cwd), ['studio/packages/y'])

    const over = evaluate({ roots: [root], budget: 1000, minHeadroom: 120 })
    assert.deepEqual(over.over.map((r) => r.cwd), ['studio/packages/y'])
    // 超限的行不再算 tight：两类判据互斥，避免同一个 cwd 被报两次。
    assert.deepEqual(over.tight.map((r) => r.cwd), ['ui'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('evaluate：报出参与累加的每一份文件与字节数（能直接定位是谁撑爆的）', () => {
  const root = fixture({ '': 111, ui: 222 })
  try {
    const ui = evaluate({ roots: [root], scan: [root] }).rows.find((r) => r.cwd === 'ui')
    assert.deepEqual(ui.files, [
      { file: 'AGENTS.md', bytes: 111 },
      { file: 'ui/AGENTS.md', bytes: 222 }
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('门禁：全绿 exit 0；超预算 exit 1；余量不足 exit 1；--budget 生效', () => {
  const root = fixture({ '': 100, ui: 100, 'studio/packages/z': 100 })
  const run = (args) => {
    try {
      return { status: 0, out: execFileSync(process.execPath, [gate, '--root', root, ...args], { encoding: 'utf8' }) }
    } catch (error) {
      return { status: error.status, out: String(error.stdout ?? '') + String(error.stderr ?? '') }
    }
  }
  try {
    // 默认预算 32768 下，这三份文件都远未接近上限。
    assert.equal(run([]).status, 0)
    assert.equal(run(['--json']).status, 0)

    // 预算压到 150：root 100 通过，ui（200）与 studio 包（100）—— studio 是独立根，只有 100。
    const tight = run(['--budget', '150'])
    assert.equal(tight.status, 1)
    assert.match(tight.out, /ui/)

    // 余量下限抬高到 32768-100：root 与 studio 包都只剩 100B 余量，必须红。
    const headroom = run(['--headroom', String(DEFAULT_BUDGET - 100)])
    assert.equal(headroom.status, 1)
    assert.match(headroom.out, /余量不足/)

    // 参数错误走 exit 2，不要被当成「门禁红了」。
    assert.equal(run(['--budget', 'nope']).status, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('默认值：预算 32768、余量下限 512（与 Codex 的 project_doc_max_bytes 一致）', () => {
  assert.equal(DEFAULT_BUDGET, 32768)
  assert.equal(MIN_HEADROOM, 512)
})
