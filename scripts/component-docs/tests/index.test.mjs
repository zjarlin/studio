// 门禁的回归测试：五条规则各给最小夹具，坏法确认都能被抓到、合规夹具确认不会误报。
// 没有这层测试，门禁本身会悄悄退化成「永远通过」。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkComponentDocs } from '../index.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'component-docs-'))
  roots.push(root)
  return root
}
const write = (root, rel, content = '') => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
/**
 * 补齐包级 README 的组件索引行。
 *
 * 索引完整性是独立的一条规则，只关心「有没有登记」：夹具里每加一个组件就顺手登记，
 * 免得每条用例先在「索引缺一行」上红一次，把真正的断言埋掉。
 *
 * 用 Map 按 root 分桶而不是模块级 Set：node:test 里多条用例跑在同一进程，
 * 全局累加会把上一条的组件带进下一条的索引，测试就会互相污染。
 */
const indexState = new Map()
const indexInto = (root, name) => {
  const names = indexState.get(root) ?? new Set()
  names.add(name)
  indexState.set(root, names)
  const rows = [...names].map((n) => `[\`${n}\`](./frontend/components/${n}/README.md)`).join('\n')
  write(root, 'packages/common/ui-kit/README.md', `# ui-kit\n\n${rows}\n`)
}

/** 一个合规组件：源码 + README + 被引用的截图 + 已登记进索引。 */
const good = (root, name = 'Widget') => {
  write(
    root,
    `packages/common/ui-kit/frontend/components/${name}/${name}.vue`,
    '<template><div /></template>'
  )
  write(root, `packages/common/ui-kit/frontend/components/${name}/docs/${name}.png`, 'png')
  write(
    root,
    `packages/common/ui-kit/frontend/components/${name}/README.md`,
    `# ${name}\n\n![${name}](./docs/${name}.png)\n`
  )
  indexInto(root, name)
}

/** 只登记索引、不建组件的用例（比如文档本身有问题的坏夹具）用这个。 */
const onlyIndex = (root, name) => indexInto(root, name)

function cleanup() {
  for (const root of roots.splice(0)) {
    indexState.delete(root)
    rmSync(root, { recursive: true, force: true })
  }
}

test('合规组件不报错，并统计到截图数', () => {
  const root = fixture()
  good(root)
  const { problems, units, withShots } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.deepEqual(problems, [])
  assert.equal(units, 1)
  assert.equal(withShots, 1)
})

test('没有 README 的组件被点名', () => {
  const root = fixture()
  write(
    root,
    'packages/common/ui-kit/frontend/components/Widget/Widget.vue',
    '<template><div /></template>'
  )
  // 索引照登记：本条要钉的是「缺 README」，不是「索引漏登记」。
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /Widget: 缺少 README\.md/)
})

test('截图放在集中目录（../ 指向别处）被拒', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, 'packages/common/ui-kit/docs/components/Widget.png', 'png')
  write(root, `${base}/README.md`, '# Widget\n\n![Widget](../../../docs/components/Widget.png)\n')
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.ok(
    problems.some((p) => /不在 \.\/docs\/ 下/.test(p)),
    problems.join('\n')
  )
})

test('docs 里有图但 README 没引用 → 死文件', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/docs/Widget.png`, 'png')
  write(root, `${base}/docs/orphan.png`, 'png')
  write(root, `${base}/README.md`, '# Widget\n\n![Widget](./docs/Widget.png)\n')
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /docs\/orphan\.png 没有被 README 引用/)
})

test('既没有截图也没有说明 → 未完成', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/README.md`, '# Widget\n\n一句话说明。\n')
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /既没有截图，也没有说明/)
})

test('写明「为什么没有截图」可以放行（依赖外部密钥的组件）', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/README.md`, '# Widget\n\n> 没有截图：需要真实后端与外部密钥。\n')
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.deepEqual(problems, [])
})

test('README 里指向不存在的相对链接被拒', () => {
  const root = fixture()
  good(root)
  write(
    root,
    'packages/common/ui-kit/frontend/components/Widget/README.md',
    '# Widget\n\n![Widget](./docs/Widget.png)\n\n见[用法](./MISSING.md)。\n'
  )
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.ok(
    problems.some((p) => /链接指向不存在的路径 \.\/MISSING\.md/.test(p)),
    problems.join('\n')
  )
})

test('独立组件包（icon-rail / finder）同样受约束', () => {
  const root = fixture()
  write(root, 'packages/common/components/icon-rail/index.vue', '<template><div /></template>')
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(units, 1)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /icon-rail: 缺少 README\.md/)
})

test('组件没登记进包级 README 索引 → 点名（有文档但点不到）', () => {
  const root = fixture()
  good(root, 'Widget')
  good(root, 'Gadget')
  // 索引只登记了 Widget，Gadget 的 README 在但点不到。
  write(
    root,
    'packages/common/ui-kit/README.md',
    '# ui-kit\n\n[`Widget`](./frontend/components/Widget/README.md)\n'
  )
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /没有登记组件 Gadget/)
})

test('索引登记齐全时不报错', () => {
  const root = fixture()
  good(root, 'Widget')
  good(root, 'Gadget')
  write(
    root,
    'packages/common/ui-kit/README.md',
    '# ui-kit\n\n[`Widget`](./frontend/components/Widget/README.md)\n[`Gadget`](./frontend/components/Gadget/README.md)\n'
  )
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.deepEqual(problems, [])
})

test('README 表格里的 prop 在源码中不存在 → 文档腐化被点名', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(
    root,
    `${base}/Widget.vue`,
    '<script setup>const props = defineProps({ size: Number })</script>'
  )
  write(root, `${base}/docs/Widget.png`, 'png')
  write(
    root,
    `${base}/README.md`,
    '# Widget\n\n![Widget](./docs/Widget.png)\n\n| prop | 说明 |\n| --- | --- |\n| `size` | 尺寸 |\n| `renamedAway` | 已改名 |\n'
  )
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /renamedAway.*在源码里找不到/)
})

test('插槽名（default/footer）不当成 prop 报错', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/Widget'
  write(root, `${base}/Widget.vue`, '<template><slot name="footer" /></template>')
  write(root, `${base}/docs/Widget.png`, 'png')
  write(
    root,
    `${base}/README.md`,
    '# Widget\n\n![Widget](./docs/Widget.png)\n\n| 插槽 | 说明 |\n| --- | --- |\n| `default` | 正文 |\n| `footer` | 底部 |\n'
  )
  onlyIndex(root, 'Widget')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.deepEqual(problems, [])
})

// ===================== 分组目录（high-level/） =====================

/** 分组里的一个组件：源码 + README + 截图，索引按真实路径登记。 */
const goodGrouped = (root, group = 'high-level', name = 'Widget') => {
  const base = `packages/common/ui-kit/frontend/components/${group}/${name}`
  write(root, `${base}/${name}.vue`, '<template><div /></template>')
  write(root, `${base}/docs/${name}.png`, 'png')
  write(root, `${base}/README.md`, `# ${name}\n\n![${name}](./docs/${name}.png)\n`)
  const rows = [...(indexState.get(root) ?? new Set())].map(
    (n) => `[\`${n}\`](./frontend/components/${n}/README.md)`
  )
  rows.push(`[\`${name}\`](./frontend/components/${group}/${name}/README.md)`)
  write(root, 'packages/common/ui-kit/README.md', `# ui-kit\n\n${rows.join('\n')}\n`)
}

test('分组目录里的组件仍按「目录即组件」受约束', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/high-level/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/README.md`, '# Widget\n\n一句话说明。\n')
  write(root, 'packages/common/ui-kit/README.md', '# ui-kit\n')
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(units, 1)
  assert.ok(
    problems.some((p) => /Widget: 既没有截图，也没有说明/.test(p)),
    problems.join('\n')
  )
})

test('分组目录自身不是组件：不要求它有自己的 README/截图，也不会被当成缺索引的组件', () => {
  const root = fixture()
  goodGrouped(root)
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.deepEqual(problems, [])
  // 只数到分组里的那个组件，不把 `high-level/` 本身算成组件。
  assert.equal(units, 1)
})

test('分组里的组件没登记进包级 README → 按真实路径点名', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/high-level/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/docs/Widget.png`, 'png')
  write(root, `${base}/README.md`, '# Widget\n\n![Widget](./docs/Widget.png)\n')
  write(root, 'packages/common/ui-kit/README.md', '# ui-kit\n\n（空索引）\n')
  const { problems } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(problems.length, 1)
  assert.match(problems[0], /没有登记组件 Widget/)
  assert.match(problems[0], /high-level\/Widget\/README\.md/)
})

test('分组里再套一层不扫描：分组只允许一层', () => {
  const root = fixture()
  const base = 'packages/common/ui-kit/frontend/components/high-level/nested/Widget'
  write(root, `${base}/Widget.vue`, '<template><div /></template>')
  write(root, `${base}/README.md`, '# Widget\n\n一句话说明。\n')
  write(root, 'packages/common/ui-kit/README.md', '# ui-kit\n')
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(units, 0)
  assert.deepEqual(problems, [])
})

test('分组目录里夹带源码文件时按「缺 README 的组件」点名，而不是静默当成分组', () => {
  const root = fixture()
  write(
    root,
    'packages/common/ui-kit/frontend/components/high-level/loose.ts',
    'export const x = 1\n'
  )
  write(root, 'packages/common/ui-kit/README.md', '# ui-kit\n')
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(units, 1)
  assert.match(problems.join('\n'), /high-level: 缺少 README\.md/)
})
