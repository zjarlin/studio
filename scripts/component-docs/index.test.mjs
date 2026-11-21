// 门禁的回归测试：五条规则各给最小夹具，坏法确认都能被抓到、合规夹具确认不会误报。
// 没有这层测试，门禁本身会悄悄退化成「永远通过」。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkComponentDocs } from './index.mjs'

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
/** 一个合规组件：源码 + README + 被引用的截图。 */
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
}

function cleanup() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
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

test('独立组件包（icon-rail / column-browser）同样受约束', () => {
  const root = fixture()
  write(root, 'packages/common/icon-rail/index.vue', '<template><div /></template>')
  const { problems, units } = checkComponentDocs({ studioRoot: root })
  cleanup()
  assert.equal(units, 1)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /icon-rail: 缺少 README\.md/)
})
