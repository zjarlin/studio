// 文档目录的回归：登记表必须与**磁盘上的 README** 对得上，链接分类必须与真实文件一致。
//
// 这一层比渲染更重要：`DOC_MODEL` 是页面的唯一入口，登记项写错（路径拼错、README 被删、
// 链接指到不存在的文件）时页面不会报错，只会显示「文档缺失」或造一条死链。
// 所以这里直接读 `common/components`，把「登记了但不存在」「存在但没登记」都钉住。
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DOC_MODEL,
  classifyHref,
  countOf,
  docEntry,
  finderItems,
  normalizePath,
  packageGroups,
  resolveImageKey,
  resolveRelative
} from '../frontend/views/system/component-docs/doc-model.mjs'
import { parseInline, parseMarkdown } from '../frontend/views/system/component-docs/markdown.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const DOCROOT = resolve(here, '../../../common/components')

test('每条登记项的 README 都真实存在', () => {
  for (const entry of DOC_MODEL) {
    assert.ok(existsSync(join(DOCROOT, entry.doc)), `登记的文档不存在：${entry.doc}`)
  }
})

test('每个能力包的 README 都登记了（不许有文档却点不到）', () => {
  const registered = new Set(DOC_MODEL.map((entry) => entry.doc))
  const packages = readdirSync(DOCROOT).filter((name) => existsSync(join(DOCROOT, name, 'package.json')))
  for (const name of packages) {
    const readme = `${name}/README.md`
    assert.ok(registered.has(readme), `包 ${name} 有 README 却没登记：${readme}`)
  }
})

test('每篇登记文档都能被解析出至少一个标题', () => {
  for (const entry of DOC_MODEL) {
    const text = readFileSync(join(DOCROOT, entry.doc), 'utf8')
    const { toc } = parseMarkdown(text)
    assert.ok(toc.length > 0, `${entry.doc} 没有解析出标题`)
  }
})

test('README 里的相对链接要么是登记过的文档，要么是仓内真实文件', () => {
  const missing = []
  for (const entry of DOC_MODEL) {
    const text = readFileSync(join(DOCROOT, entry.doc), 'utf8')
    const { blocks } = parseMarkdown(text)
    for (const href of collectLinks(blocks)) {
      const target = classifyHref(entry.doc, href)
      if (target.kind === 'external' || target.kind === 'anchor') continue
      if (target.kind === 'doc') continue
      // asset：相对文档所在目录解析到仓内文件（`AGENTS.md`、`../shared/x.mjs` 这类）。
      const path = resolve(DOCROOT, target.path)
      if (!existsSync(path)) missing.push(`${entry.doc} -> ${href}（${path}）`)
    }
  }
  assert.deepEqual(missing, [], `README 里有打不开的相对链接：\n${missing.join('\n')}`)
})

test('README 里引用的截图都在自己的 docs/ 下且真实存在', () => {
  const missing = []
  for (const entry of DOC_MODEL) {
    const text = readFileSync(join(DOCROOT, entry.doc), 'utf8')
    const { blocks } = parseMarkdown(text)
    for (const src of collectImages(blocks)) {
      if (/^https?:/i.test(src)) continue
      const key = resolveRelative(entry.doc, src)
      assert.ok(key.startsWith(entry.doc.slice(0, entry.doc.lastIndexOf('/'))) || key.includes('/docs/'), `${entry.doc} 的图片跑出了自己的目录：${src} -> ${key}`)
      assert.ok(existsSync(join(DOCROOT, key)), `${entry.doc} 引用了不存在的图片：${src} -> ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('包分组：同一包的文档连续，顺序按首次出现', () => {
  const groups = packageGroups()
  assert.deepEqual(
    groups.map((group) => group.id),
    ['ui-foundation', 'icon-rail', 'finder', 'canvas-kernel', 'large-screen-cockpit', 'online-openapi', 'mobile-components']
  )
  const total = groups.reduce((sum, group) => sum + group.docs.length, 0)
  assert.equal(total, DOC_MODEL.length)
  assert.deepEqual(countOf(), { packages: groups.length, docs: DOC_MODEL.length })
})

test('分栏节点只带 id / label / children', () => {
  for (const item of finderItems()) {
    assert.deepEqual(Object.keys(item).sort(), ['children', 'id', 'label'])
    for (const child of item.children) assert.deepEqual(Object.keys(child).sort(), ['id', 'label'])
    for (const child of item.children) assert.ok(docEntry(child.id), `侧栏节点不是登记文档：${child.id}`)
  }
})

test('normalizePath：消点、消上级、越界保留', () => {
  assert.equal(normalizePath('a/./b/../c'), 'a/c')
  assert.equal(normalizePath('./docs/x.png'), 'docs/x.png')
  assert.equal(normalizePath('../../x'), '../../x')
  assert.equal(normalizePath('a//b/'), 'a/b')
})

test('resolveRelative：相对文档所在目录', () => {
  assert.equal(resolveRelative('finder/README.md', './docs/default.png'), 'finder/docs/default.png')
  assert.equal(resolveRelative('large-screen-cockpit/frontend/components/cockpit-panel/README.md', '../../../shared/resolve.mjs'), 'large-screen-cockpit/shared/resolve.mjs')
  assert.equal(resolveRelative('finder/README.md', 'https://x.dev/a'), 'https://x.dev/a')
  assert.equal(resolveRelative('finder/README.md', '#api'), '#api')
})

test('classifyHref：doc / external / asset / anchor', () => {
  assert.equal(classifyHref('finder/README.md', './AGENTS.md').kind, 'asset')
  assert.equal(classifyHref('large-screen-cockpit/README.md', './frontend/components/cockpit-panel/README.md').kind, 'doc')
  assert.equal(classifyHref('ui-foundation/README.md', '../../ui-kit/README.md').kind, 'asset')
  assert.equal(classifyHref('finder/README.md', 'https://developer.mozilla.org/').kind, 'external')
  assert.equal(classifyHref('finder/README.md', '#键盘').kind, 'anchor')
  // 从 `common/components/ui-foundation/` 出发要爬出 `components/` 才到 `common/ui-kit/`，
  // 所以归一化后仍带一层 `..`；这是诚实结果，页面按它显示仓内路径。
  assert.equal(classifyHref('ui-foundation/README.md', '../../ui-kit/README.md').path, '../ui-kit/README.md')
})

test('classifyHref：站内文档带 hash 时保留锚点', () => {
  const target = classifyHref('large-screen-cockpit/README.md', './frontend/components/cockpit-panel/README.md#三种状态')
  assert.deepEqual(target, { kind: 'doc', doc: 'large-screen-cockpit/frontend/components/cockpit-panel/README.md', hash: '三种状态' })
})

test('resolveImageKey：查不到就返回 undefined（页面回落 alt）', () => {
  assert.equal(resolveImageKey('finder/README.md', './docs/default.png', {}), undefined)
  assert.equal(
    resolveImageKey('finder/README.md', './docs/default.png', { 'finder/docs/default.png': '/x.png' }),
    '/x.png'
  )
  assert.equal(resolveImageKey('finder/README.md', 'https://x.dev/a.png', {}), 'https://x.dev/a.png')
})

test('docEntry 对未登记返回 undefined', () => {
  assert.equal(docEntry('nope/README.md'), undefined)
  assert.equal(docEntry('finder/README.md')?.package, 'finder')
})

/** 递归收块结构里的链接（引用块会再套一层 blocks）。 */
function collectLinks(blocks, out = []) {
  for (const block of blocks ?? []) {
    if (block.kind === 'paragraph' || block.kind === 'heading') collectLinkSpans(block.spans, out)
    if (block.kind === 'list') for (const item of block.items) collectLinkSpans(item.spans, out)
    if (block.kind === 'table') {
      for (const cell of block.head) collectLinkSpans(parseInline(cell), out)
      for (const row of block.rows) for (const cell of row) collectLinkSpans(parseInline(cell), out)
    }
    if (block.kind === 'quote') collectLinks(block.blocks, out)
  }
  return out
}

function collectLinkSpans(spans, out = []) {
  for (const span of spans ?? []) {
    if (span.kind === 'link') out.push(span.href)
    if (span.spans) collectLinkSpans(span.spans, out)
  }
  return out
}

/** 递归收图片地址。 */
function collectImages(blocks, out = []) {
  for (const block of blocks ?? []) {
    if (block.kind === 'image') out.push(block.src)
    if (block.kind === 'quote') collectImages(block.blocks, out)
  }
  return out
}
