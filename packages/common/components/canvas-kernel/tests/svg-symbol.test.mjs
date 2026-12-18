import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mapColor,
  readTransform,
  stripFence,
  svgSourceFromParts,
  svgSymbolParts,
  transformPath
} from '../frontend/template/svg-symbol.mjs'

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
  stroke="#0f172a" stroke-width="2" stroke-linecap="round">
  <circle cx="12" cy="12" r="9"/>
  <path d="M12 7v5l3 2"/>
</svg>`

test('标准 SVG 按 viewBox 等比缩放到图元尺寸', () => {
  const { parts, viewBox, scale } = svgSymbolParts(icon)
  assert.deepEqual(viewBox, { x: 0, y: 0, width: 24, height: 24 })
  assert.equal(scale, 128 / 24)
  assert.equal(parts.length, 2)
  // 圆心的 12,12 落在图元中心；半径 9 放大到 48。
  assert.match(parts[0].d, /^M16 64A48 48 0 1 0 112 64/)
  assert.equal(parts[0].fill, 'none')
  assert.equal(parts[0].stroke, 'outline')
})

test('旧静态 parts 可以还原成 SVG 源码并再次编译', () => {
  const parts = [
    { id: 'tank', d: 'M 8 16 H 120 V 112 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
    { id: 'label', text: '示例 & 池', x: 64, y: 104, fontSize: 12, fill: 'outline' },
    { id: 'icon', image: 'data:image/png;base64,AA==', x: 4, y: 4, width: 16, height: 16 }
  ]
  const source = svgSourceFromParts(parts, { width: 128, height: 128 })
  assert.match(source, /<path id="tank"/)
  assert.match(source, />示例 &amp; 池<\/text>/)
  assert.match(source, /<image id="icon"/)

  const compiled = svgSymbolParts(source, { width: 128, height: 128 }).parts
  assert.equal(compiled[0].d, 'M8 16L120 16L120 112L8 112Z')
  assert.equal(compiled[0].fill, 'body')
  assert.equal(compiled[0].stroke, 'outline')
  assert.equal(compiled[1].text, '示例 & 池')
  assert.equal(compiled[2].image, 'data:image/png;base64,AA==')
})

test('没有部件时不伪造 SVG 源码', () => {
  assert.throws(() => svgSourceFromParts([]), /没有可导出/)
})

test('颜色映射到调色板：语义色与十六进制都能归位', () => {
  assert.equal(mapColor('#fff'), 'body')
  assert.equal(mapColor('#94a3b8'), 'muted')
  assert.equal(mapColor('#0f172a'), 'outline')
  assert.equal(mapColor('#38bdf8'), 'accent')
  assert.equal(mapColor('#f59e0b'), 'warm')
  assert.equal(mapColor('none'), 'none')
  assert.equal(mapColor('transparent'), 'none')
  assert.equal(mapColor('rgba(14,165,233,.8)'), 'accent')
})

test('iconfont 的显式闭合图形与自闭合图形导入一致', () => {
  const source = `<svg class="icon" style="width:1em;height:1em;fill:currentColor" viewBox="0 0 1024 1024">
    <defs><linearGradient id="g"><stop stop-color="#22c55e"/></linearGradient></defs>
    <g transform="translate(10 20)">
      <path d="M100 100h300v300h-300z" fill="#982C15" p-id="1133"/>
      <rect width="100" height="200" fill="url(#g)"/>
      <circle cx="500" cy="500" r="20"/>
      <ellipse cx="600" cy="600" rx="20" ry="30"/>
      <line x1="0" y1="0" x2="100" y2="100"/>
      <polygon points="0,0 100,0 100,100"/>
      <polyline points="0,0 100,100 200,0"/>
    </g>
  </svg>`
  const paired = source.replace(/<(\w+)\b([^>]*?)\/>/g, '<$1$2></$1>')
  assert.deepEqual(svgSymbolParts(paired), svgSymbolParts(source))
  assert.equal(svgSymbolParts(paired).parts.length, 7)
})

test('SVG 图形未闭合或结束标签不匹配仍报错', () => {
  assert.throws(() => svgSymbolParts('<path d="M0 0L1 1">'), /没有闭合/)
  assert.throws(() => svgSymbolParts('<svg><path d="M0 0L1 1"></rect></svg>'), /多余的 <\/rect>/)
})

test('g 上的 fill/stroke/stroke-width 被子元素继承', () => {
  const { parts } = svgSymbolParts(`<svg viewBox="0 0 100 100">
    <g fill="none" stroke="#e11d48" stroke-width="4">
      <path d="M10 50h80"/>
      <g stroke="#94a3b8"><circle cx="50" cy="50" r="10"/></g>
    </g>
  </svg>`)
  assert.equal(parts[0].stroke, 'warm')
  assert.equal(parts[0].fill, 'none')
  assert.equal(parts[1].stroke, 'muted')
})

test('transform 烘焙进路径，画布不再需要变换', () => {
  const { parts } = svgSymbolParts(`<svg viewBox="0 0 100 100">
    <g transform="translate(50 50) rotate(45) scale(2)">
      <rect x="-10" y="-10" width="20" height="20" fill="#f00"/>
    </g>
  </svg>`)
  // 旋转 45° 的正方形，顶点落在对角线方向。
  assert.match(parts[0].d, /^M64 27\.796L100\.204 64L64 100\.204L27\.796 64Z$/)
})

test('相对路径命令与 H/V 正确展开', () => {
  assert.equal(
    transformPath('m1 1 h5 v5 h-5 z', readTransform('scale(2)')),
    'M2 2L12 2L12 12L2 12Z'
  )
})

test('弧线在镜像与旋转下保持方向', () => {
  assert.equal(transformPath('M0 0A10 10 0 0 1 20 0', readTransform('scale(-1 1)')),
    'M0 0A10 10 180 0 0 -20 0')
  assert.equal(transformPath('M0 0A10 10 0 0 1 20 0', readTransform('rotate(90)')),
    'M0 0A10 10 90 0 1 0 20')
})

test('style 属性与元素属性同权，渐变取首个色标', () => {
  const { parts } = svgSymbolParts(`<svg viewBox="0 0 100 100">
    <defs><linearGradient id="g"><stop stop-color="#22c55e"/><stop stop-color="#000"/></linearGradient></defs>
    <rect style="fill:url(#g);stroke:#334155;stroke-width:4" x="10" y="10" width="80" height="80" rx="12"/>
  </svg>`)
  assert.equal(parts[0].fill, 'accent')
  assert.equal(parts[0].stroke, 'outline')
  assert.match(parts[0].d, /^M28\.16 12\.8L99\.84 12\.8A15\.36/)
})

test('文本按 text-anchor 折算成居中坐标', () => {
  const { parts } = svgSymbolParts(
    '<svg viewBox="0 0 100 100"><text x="50" y="60" font-size="20" text-anchor="middle" fill="#fff">泵 P-01</text></svg>'
  )
  assert.equal(parts[0].text, '泵 P-01')
  assert.equal(parts[0].x, 64)
  assert.equal(parts[0].fill, 'body')
})

test('省略外层 svg 也能导入一组图形', () => {
  const { parts } = svgSymbolParts('<rect width="10" height="10" fill="#2563eb"/><circle cx="5" cy="5" r="2" fill="#fff"/>')
  assert.equal(parts.length, 2)
})

test('Markdown 围栏与 XML 声明会被自动剥掉', () => {
  assert.match(stripFence('```svg\n<svg/>\n```'), /^<svg\/>$/)
  const { parts } = svgSymbolParts('<?xml version="1.0"?>\n<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#fff"/></svg>')
  assert.equal(parts.length, 1)
})

test('不支持的写法给出可执行改法，而不是画错', () => {
  assert.throws(() => svgSymbolParts('<svg><use href="#a"/></svg>'), /展开成普通图形/)
  assert.throws(() => svgSymbolParts('<svg><style>.a{fill:red}</style></svg>'), /fill\/stroke 属性/)
  assert.throws(() => svgSymbolParts('<svg><filter id="f"/></svg>'), /去掉滤镜/)
  assert.throws(
    () => svgSymbolParts('<svg><image href="https://x/y.png" width="10" height="10"/></svg>'),
    /外链图片/
  )
  assert.throws(() => svgSymbolParts('<svg></svg>'), /没有可绘制的图形/)
})

test('部件数量超过协议上限时报错', () => {
  const body = Array.from({ length: 130 }, (_, index) => `<circle cx="${index}" cy="1" r="1"/>`).join('')
  assert.throws(() => svgSymbolParts(`<svg viewBox="0 0 200 200">${body}</svg>`), /上限 128/)
})

test('模型前后夹带的说明文字会被忽略', () => {
  const { parts } = svgSymbolParts(
    '这是泵的图标：<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg> 按需修改颜色即可。'
  )
  assert.equal(parts.length, 1)
})
