// Markdown 解析的回归：判据只认「块结构与行内片段」，不比对渲染结果。
// 夹具复刻的是本仓 README 里真实出现过的形状（表格里带竖线的行内代码、围栏里的 CSS、
// 引用行、独立成行的图片），三种回归最容易在「改一个分支」时静默坏掉。
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseInline, parseMarkdown, plainText, splitTableRow } from '../frontend/views/system/component-docs/markdown.mjs'

test('splitTableRow 不把行内代码里的竖线当分隔符', () => {
  assert.deepEqual(splitTableRow('| `a|b` | `max/min-width|height` | c |'), ['`a|b`', '`max/min-width|height`', 'c'])
})

test('splitTableRow 认转义竖线', () => {
  assert.deepEqual(splitTableRow('| a \\| b | c |'), ['a | b', 'c'])
})

test('标题带 id 与目录，重名加序号', () => {
  const { blocks, toc } = parseMarkdown('# A\n\n## API\n\n## API\n')
  assert.deepEqual(
    blocks.filter((block) => block.kind === 'heading').map((block) => [block.level, block.id]),
    [
      [1, 'a'],
      [2, 'api'],
      [2, 'api-1']
    ]
  )
  assert.deepEqual(toc.map((item) => item.text), ['A', 'API', 'API'])
})

test('标题里的行内代码不进锚点', () => {
  const { toc } = parseMarkdown('## `ProjectSymbolLibrary` 的规则\n')
  assert.equal(toc[0].text, 'ProjectSymbolLibrary 的规则')
})

test('围栏代码块整段保留，里面的 # 与 | 不算标题 / 表格', () => {
  const source = '```css\n.a {\n  --x: 1px; /* # not heading */\n}\n```\n'
  const { blocks } = parseMarkdown(source)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].kind, 'code')
  assert.equal(blocks[0].lang, 'css')
  assert.match(blocks[0].code, /--x: 1px/)
})

test('表格：表头、对齐与行', () => {
  const { blocks } = parseMarkdown('| a | b |\n| --- | ---: |\n| 1 | 2 |\n')
  assert.equal(blocks[0].kind, 'table')
  assert.deepEqual(blocks[0].head, ['a', 'b'])
  assert.deepEqual(blocks[0].align, ['left', 'right'])
  assert.deepEqual(blocks[0].rows, [['1', '2']])
})

test('无序与有序列表都收，顺序保持', () => {
  const { blocks } = parseMarkdown('- 一\n- 二\n\n1. 甲\n2. 乙\n')
  assert.deepEqual(
    blocks.map((block) => [block.kind, block.ordered, block.items.length]),
    [
      ['list', false, 2],
      ['list', true, 2]
    ]
  )
})

test('引用块内部再解析（README 的文件头引用）', () => {
  const { blocks } = parseMarkdown('> 依赖入口与维护约束见 [AGENTS.md](./AGENTS.md)；本文件只讲使用。\n')
  assert.equal(blocks[0].kind, 'quote')
  assert.equal(blocks[0].blocks[0].kind, 'paragraph')
  const link = blocks[0].blocks[0].spans.find((span) => span.kind === 'link')
  assert.equal(link.href, './AGENTS.md')
})

test('独立成行的图片成为 image 块，标题与正文里的不算', () => {
  const { blocks } = parseMarkdown('![三层展开](./docs/default.png)\n\n正文里的 ![x](./docs/x.png) 不算块。\n')
  assert.equal(blocks[0].kind, 'image')
  assert.equal(blocks[0].src, './docs/default.png')
  assert.equal(blocks[1].kind, 'paragraph')
})

test('段落遇到块起始就断开，不吞后面的列表', () => {
  const { blocks } = parseMarkdown('一段话\n- 列表项\n')
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['paragraph', 'list']
  )
})

test('行内：代码优先于加粗，加粗内部的代码仍然成段', () => {
  const spans = parseInline('**粗 `code`** 与 `a|b`')
  assert.equal(spans[0].kind, 'strong')
  assert.equal(spans[0].spans[0].kind, 'text')
  assert.equal(spans[0].spans[1].kind, 'code')
  assert.equal(spans[0].spans[1].text, 'code')
  assert.equal(spans[2].kind, 'code')
  assert.equal(spans[2].text, 'a|b')
})

test('行内：未闭合的语法原样保留为文本', () => {
  assert.equal(plainText(parseInline('` 未闭合')), '` 未闭合')
  assert.equal(plainText(parseInline('** 未闭合')), '** 未闭合')
})

test('行内：转义反斜杠', () => {
  assert.equal(plainText(parseInline('a\\*b\\*c')), 'a*b*c')
})

test('行内：链接内的方括号与地址里的括号', () => {
  const spans = parseInline('[a [b] c](./x.md)')
  assert.equal(spans[0].kind, 'link')
  assert.equal(spans[0].href, './x.md')
  assert.equal(plainText(spans[0].spans), 'a [b] c')
})

test('plainText 抹掉标记、保留图片 alt', () => {
  assert.equal(plainText(parseInline('**粗** `code` ![图](./a.png)')), '粗 code 图')
})

test('空文档返回空结果，不抛错', () => {
  assert.deepEqual(parseMarkdown(''), { blocks: [], toc: [] })
  assert.deepEqual(parseMarkdown(undefined), { blocks: [], toc: [] })
})

test('真实 README 的片段能整篇解析且有标题树', () => {
  const source = [
    '# Finder',
    '',
    '> 依赖入口见 [AGENTS.md](./AGENTS.md)；本文件只讲使用。',
    '',
    '| prop | 类型 | 说明 |',
    '| --- | --- | --- |',
    '| `items` | `FinderNode[]` | 根层同级节点 |',
    '',
    '## 形态',
    '',
    '![三层展开](./docs/default.png)'
  ].join('\n')
  const { blocks, toc } = parseMarkdown(source)
  assert.deepEqual(toc.map((item) => item.text), ['Finder', '形态'])
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['heading', 'quote', 'table', 'heading', 'image']
  )
})
