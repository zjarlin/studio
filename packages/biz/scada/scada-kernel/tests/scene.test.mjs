import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDrawingCommands, exportSceneSvg, MAX_BACKGROUND_IMAGE_CHARS, validateScene } from '../frontend/graphics/scene.mjs'

// 节点落位的夹取规则：小图标要给右下角名称标签留位置（144×145 的标签框），
// 而整页级图元（1024×640 的多文件源码包）比标签框宽得多，右/下边界必须按图元自身尺寸算。
// 「铺满画布」按钮要能真的铺满，就靠这条边界；历史上写成 Math.max(symbol.width, 144) 时，
// 1024 宽的图元算出的 boundX 为负，x 被锁在 112.5，铺满永远差一截。
//
// 左边界另有 16px 冗余（minX = -NODE_BOX_MIN_X）：标签框相对图元是 x=-16..144，节点原点
// 至少要 16 才能让标签左沿不出画布。所以「图元装得下」时 x 的最小值是 16，不是 0；
// 只有图元本身比画布还宽（boundX=0）时才会压到 0 —— 铺满正是这种情形。
const catalog = [
  { code: 'page', name: '整页图元', width: 1024, height: 640, ports: [] },
  { code: 'icon', name: '图标', width: 128, height: 128, ports: [] }
]
const node = (symbol, x, y, scale = 1) => ({
  id: 'node-1', symbol, x, y, scale, rotation: 0, label: '', state: 'idle'
})
const scene = (width, height, nodes) => ({ version: 1, width, height, nodes, connections: [] })
const place = (nodes, options) => {
  const result = validateScene(scene(1440, 900, nodes), catalog, options)
  return { x: result.nodes[0].x, y: result.nodes[0].y }
}

test('整页图元按画幅铺满：x/y 归零不被 144px 标签框顶回来', () => {
  // 1440×900 ÷ 1024×640 = 1.40625，正是「铺满画布」算出的缩放。
  assert.deepEqual(place([node('page', 0, 0, 1.4063)]), { x: 0, y: 0 })
})

test('整页图元比画布略宽时贴左边界，而不是被钳到中间', () => {
  assert.deepEqual(place([node('page', 0, 0, 1.5)]), { x: 0, y: 0 })
  assert.deepEqual(place([node('page', 320, 0, 1.5)]), { x: 0, y: 0 })
})

test('小图标仍按 144×145 的标签包围盒夹在画布内', () => {
  // 右边界 1440-144=1296；下边界 900-154=746（图元高 128 + 标签命中区 26）。
  assert.deepEqual(place([node('icon', 5000, 0)]), { x: 1296, y: 0 })
  assert.deepEqual(place([node('icon', 1400, 0)]), { x: 1296, y: 0 })
  // 左边界 16：再往左名称标签就露出画布了。
  assert.deepEqual(place([node('icon', -500, 0)]), { x: 16, y: 0 })
  assert.deepEqual(place([node('icon', 0, 5000)]), { x: 16, y: 746 })
})

test('整页图元的下边界按自身高度 + 26 的命中区算', () => {
  // 640+26=666 ⇒ 900-666=234；宽度 1024 装得下，所以 x 只能到 16。
  assert.deepEqual(place([node('page', 0, 600)]), { x: 16, y: 234 })
  // 放大 2 倍后比画布还高，高度/位置一起归零。
  assert.deepEqual(place([node('page', 0, 0, 2)]), { x: 0, y: 0 })
})

test('local 模式（组合内部坐标系）完全不夹取', () => {
  assert.deepEqual(place([node('icon', 5000, 5000)], { local: true }), { x: 5000, y: 5000 })
})

// 画面底色：图纸属性，不是图元装饰。
//
// 它必须能被保存下来（`validateScene` 是**白名单**，不加这一条就会在保存时被悄悄裁掉），
// 同时又不能顺手把既有画面改成白底 —— 没写这个字段的画面必须原样不带它，
// 让画布继续跟随主题。这两条合起来才是「可设置、且不改变存量」。
test('画面底色原样往返，并被归一成小写', () => {
  const result = validateScene({ ...scene(1440, 900, []), background: '#FFFFFF' }, catalog)
  assert.equal(result.background, '#ffffff')
})

test('没声明底色时输出里也不出现这个字段（存量画面继续跟随主题）', () => {
  const result = validateScene(scene(1440, 900, []), catalog)
  assert.equal('background' in result, false)
})

test('底色只收六位十六进制：写 rgba()/渐变/空串一律拒绝', () => {
  // 允许任意 CSS 颜色就要在画布、SVG 导出、缩略图三处各写一遍解析器，
  // 而它们不会同时支持同一套语法 —— 那正是「编辑态对、导出后不对」的来源。
  for (const value of ['red', 'rgba(0,0,0,0.5)', 'linear-gradient(#fff,#000)', '', '#fff']) {
    assert.throws(
      () => validateScene({ ...scene(1440, 900, []), background: value }, catalog),
      /invalidBackground/,
      `应当拒绝 ${JSON.stringify(value)}`
    )
  }
})

// ---- resize：画布尺寸也是一条绘图指令 ----
//
// 整页级图元（1400×840）放不进 1440×900 的默认画布，「撑开画布 + 加图元」必须是
// **同一个** `applyDrawingCommands` 批次：分两次写会出现一帧错位，撤销一次也只回退一半。
test('resize 撑开画布后，落点不再被夹回左上角', () => {
  const big = { code: 'split', name: '左树右表', width: 1400, height: 840, ports: [] }
  const first = { id: 'a', symbol: 'split', x: 20, y: 20, scale: 1, rotation: 0, label: '', state: 'idle' }
  const second = { id: 'b', symbol: 'split', x: 20, y: 880, scale: 1, rotation: 0, label: '', state: 'idle' }
  const result = applyDrawingCommands(
    { version: 1, width: 1440, height: 900, nodes: [first], connections: [] },
    [{ op: 'resize', width: 1420, height: 1746 }, { op: 'add', node: second }],
    [big]
  )
  assert.equal(result.width, 1420)
  assert.equal(result.height, 1746)
  assert.equal(result.nodes[1].y, 880, '撑开画布之后 y 必须原样保留')
})

test('resize 超出 320..8192 / 240..8192 直接拒绝', () => {
  const base = { version: 1, width: 1440, height: 900, nodes: [], connections: [] }
  for (const [width, height] of [[319, 900], [1440, 239], [8193, 900], [1440, 8193]]) {
    assert.throws(() => applyDrawingCommands(base, [{ op: 'resize', width, height }]), /invalidDocument/)
  }
})

// ---- backgroundImage：CAD 底图 ----
//
// CAD 整套图纸动辄上万实体，逐个转成可编辑对象会撞上 500 个对象的场景上限。
// 底图是画面的显示属性：随画面一起入库、不参与选择/命中/对象计数，因此必须
// 走白名单往返，而不是在保存时被静默裁掉（那正是「导入成功但刷新后什么都没有」）。
const imageDataUrl = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='

test('底图 data URL 原样往返，且不会被改写成别的字段', () => {
    for (const value of [
        imageDataUrl,
        'data:image/png;base64,iVBORw0KGgo=',
        'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        'data:image/webp;base64,UklGRg=='
    ]) {
        const result = validateScene({ ...scene(1440, 900, []), backgroundImage: value }, catalog)
        assert.equal(result.backgroundImage, value)
        assert.equal('background' in result, false)
    }
})

test('没声明底图时输出里不出现 backgroundImage（存量画面不新增字段）', () => {
    const result = validateScene(scene(1440, 900, []), catalog)
    assert.equal('backgroundImage' in result, false)
})

test('底图只收内嵌 data:image base64；外链、明文 SVG、空 base64 与非图片统一拒绝', () => {
    for (const value of [
        'https://example.com/plan.svg',
        'data:image/svg+xml;utf8,<svg/>',
        'data:image/png;base64,',
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        'data:image/svg+xml;base64,PHN2Zy8+ #fragment',
        `data:image/png;base64,${'A'.repeat(MAX_BACKGROUND_IMAGE_CHARS + 1)}`
    ]) {
        assert.throws(
            () => validateScene({ ...scene(1440, 900, []), backgroundImage: value }, catalog),
            /invalidBackgroundImage/,
            `应当拒绝 ${JSON.stringify(value.slice(0, 40))}`
        )
    }
})

test('导出 SVG 时底图位于底色之上、对象之下，且 local 组合不继承外层底图', () => {
    const svg = exportSceneSvg(
        { ...scene(1440, 900, []), background: '#FFFFFF', backgroundImage: imageDataUrl },
        catalog
    )
    assert.match(svg, /<rect width="100%" height="100%" fill="#ffffff"\/>/)
    assert.ok(svg.includes(`<image href="${imageDataUrl}" x="0" y="0" width="1440" height="900"`))
    assert.ok(svg.indexOf('<rect') < svg.indexOf('<image'))

    const local = exportSceneSvg(
        { ...scene(1440, 900, []), backgroundImage: imageDataUrl },
        catalog,
        { local: true }
    )
    assert.equal(local.includes('<image'), false)
})
