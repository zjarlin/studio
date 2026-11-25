import assert from 'node:assert/strict'
import test from 'node:test'
import { pathPoints, svgFragmentBounds, wrapBareSvgFragment } from '../frontend/template/svg-fragment.mjs'
import { htmlSymbolFragment, sanitizeHtmlSymbol, htmlSymbolSvgDocument } from '../frontend/template/html-symbol.mjs'

// 用户在「新建项目图元 → HTML」里粘的往往是矢量描摹结果：一串 <path>，
// 没有 <svg> 外壳。没有外壳时浏览器把它当未知元素，保存能过、预览全白。
test('裸 <path> 片段补出带包围盒的 <svg> 外壳', () => {
  const source = '<path d="M10 20L110 120Z" fill="#fff"/><path d="M30 40L50 60"/>'
  const wrapped = wrapBareSvgFragment(source)
  assert.ok(wrapped.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="'))
  assert.ok(wrapped.includes('preserveAspectRatio="xMidYMid meet"'))
  assert.ok(wrapped.endsWith('</svg>'))
  // viewBox 覆盖 10..110 / 20..120，外加 2% 留白。
  const box = /viewBox="([^"]+)"/.exec(wrapped)[1].split(' ').map(Number)
  assert.ok(box[0] <= 10 && box[1] <= 20)
  assert.ok(box[0] + box[2] >= 110 && box[1] + box[3] >= 120)
})

test('已经有 <svg>、混排 HTML、或没有图形时保持原样', () => {
  const withRoot = '<svg viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>'
  assert.equal(wrapBareSvgFragment(withRoot), withRoot)
  const mixed = '<div><span>标题</span><path d="M0 0L10 10"/></div>'
  assert.equal(wrapBareSvgFragment(mixed), mixed)
  assert.equal(wrapBareSvgFragment('<p>纯文字</p>'), '<p>纯文字</p>')
  assert.equal(wrapBareSvgFragment(''), '')
})

test('<style> 提到外壳外面，仍然作用于整个图元盒子', () => {
  const source = '<style>.hot{fill:#f00}</style><path d="M0 0L10 10" class="hot"/>'
  const wrapped = wrapBareSvgFragment(source)
  assert.ok(wrapped.indexOf('<style>') < wrapped.indexOf('<svg'))
})

test('包围盒认得相对命令、H/V、弧与基本图形', () => {
  // 相对 l 从 (10,10) 走到 (30,15)
  assert.deepEqual(pathPoints('M10 10 l20 5'), [
    { x: 10, y: 10 },
    { x: 30, y: 15 }
  ])
  const bounds = svgFragmentBounds(
    '<path d="M0 0 h10 v10"/>' +
      '<rect x="20" y="20" width="10" height="10"/>' +
      '<circle cx="50" cy="50" r="5"/>' +
      '<ellipse cx="70" cy="70" rx="4" ry="6"/>' +
      '<line x1="80" y1="80" x2="90" y2="85"/>' +
      '<polygon points="100,100 110,100 105,110"/>' +
      '<path d="M0 0 A 5 5 0 0 1 20 20"/>'
  )
  assert.equal(bounds.x, 0)
  assert.equal(bounds.y, 0)
  assert.equal(bounds.width, 110)
  assert.equal(bounds.height, 110)
})

test('算不出包围盒时回落到图元盒子尺寸', () => {
  const text = wrapBareSvgFragment('<path d="M0 0"/>', { width: 64, height: 32 })
  assert.equal(/viewBox="([^"]+)"/.exec(text)[1], '0 0 64 32')
})

test('整段 HTML 文档里只有裸图形时，同样补外壳', () => {
  const document = '<!doctype html><html><head><style>.hot{fill:#f00}</style></head>' +
    '<body><path d="M0 0L10 10" class="hot"/></body></html>'
  const fragment = htmlSymbolFragment(document)
  assert.ok(fragment.includes('<svg xmlns="http://www.w3.org/2000/svg"'))
  assert.ok(fragment.includes('.hot{fill:#f00}'))

  const cleaned = sanitizeHtmlSymbol(document)
  assert.ok(cleaned.includes('<svg xmlns="http://www.w3.org/2000/svg"'))
  // 快照：外层 svg 承载 foreignObject，内联 svg 是被补出来的那一份，二者各一次。
  assert.equal((htmlSymbolSvgDocument({ html: cleaned }).match(/<svg/g) ?? []).length, 2)
  assert.ok(htmlSymbolSvgDocument({ html: cleaned }).includes('<foreignObject'))
})

test('带插值/指令的片段不按源码算包围盒（坐标还不是最终值）', () => {
  const source = '<path d="M{{ x }} 0 L100 100" :fill="color"/>'
  const wrapped = wrapBareSvgFragment(source, { width: 64, height: 48 })
  assert.equal(/viewBox="([^"]+)"/.exec(wrapped)[1], '0 0 64 48')
})

test('裸图形里的 <script> 留在外壳外面（实时文档要能执行它）', () => {
  const wrapped = wrapBareSvgFragment('<path d="M0 0L10 10"/><script>window.x = 1</script>')
  assert.ok(wrapped.indexOf('<script>') > wrapped.indexOf('</svg>'))
})

test('只有会被清洗掉的内容时不补外壳（避免空 <svg> 骗过可见性判定）', () => {
  const source = '<image src="https://x/a.png"/>'
  assert.equal(wrapBareSvgFragment(source), source)
})
