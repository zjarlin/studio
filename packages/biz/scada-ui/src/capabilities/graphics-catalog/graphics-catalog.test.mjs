import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CONTROLS,
  GALLERY_CATEGORIES,
  PRIMITIVES,
  catalogSummary,
  createGallery,
  defineGalleryItem,
  describeControl,
  describePrimitive,
  listControls,
  listPrimitives
} from './graphics-catalog.mjs'

// 白皮书 §5.7.1 图形对象：十余种图元、数十种控件、30+ 分类图库。

test('图元覆盖白皮书列出的十余种基本图元', () => {
  const codes = listPrimitives().map((item) => item.code)
  for (const expected of ['TEXT', 'LINE', 'PLUMB', 'RECT', 'ROUND_RECT', 'ELLIPSE', 'SECTOR', 'POLYGON', 'POLYLINE', 'BEZIER']) {
    assert.ok(codes.includes(expected), `缺少图元 ${expected}`)
  }
  assert.ok(PRIMITIVES.length >= 12)
  assert.equal(describePrimitive('rect').label, '矩形')
  assert.equal(describePrimitive('nope'), null)
})

test('控件含基础控件与复杂数据展示控件', () => {
  const base = listControls('BASE').map((item) => item.code)
  for (const expected of ['EDIT', 'COMBO', 'TEXTAREA', 'TREE', 'VECTOR_IMAGE', 'IMAGE_BUTTON']) {
    assert.ok(base.includes(expected), `缺少基础控件 ${expected}`)
  }
  const data = listControls('DATA').map((item) => item.code)
  for (const expected of ['BAIDU_GIS', 'QRCODE', 'PDF', 'MEDIA', 'CAROUSEL']) {
    assert.ok(data.includes(expected), `缺少复杂控件 ${expected}`)
  }
  assert.throws(() => listControls('NOPE'), /未知控件分组/)
  assert.equal(describeControl('tree').label, '树形控件')
  assert.equal(describeControl('nope'), null)
})

test('图库分类达 30 种以上', () => {
  assert.ok(GALLERY_CATEGORIES.length >= 30, `分类数 ${GALLERY_CATEGORIES.length} 不足 30`)
  assert.ok(GALLERY_CATEGORIES.includes('化工'))
})

test('defineGalleryItem 校验编码、分类与图元', () => {
  const item = defineGalleryItem({
    code: 'pump-2d',
    category: '泵',
    primitives: [{ primitive: 'ELLIPSE', geometry: { cx: 0, cy: 0, rx: 10, ry: 10 } }],
    animations: [{ kind: 'ROTATE', trigger: 'running' }],
    bindings: ['running']
  })
  assert.equal(item.category, '泵')
  assert.equal(item.primitives[0].primitive, 'ELLIPSE')
  assert.throws(() => defineGalleryItem({ code: '', category: '泵', primitives: [{ primitive: 'RECT' }] }), /缺少编码/)
  assert.throws(() => defineGalleryItem({ code: 'x', category: 'NOPE', primitives: [{ primitive: 'RECT' }] }), /未知图库分类/)
  assert.throws(() => defineGalleryItem({ code: 'x', category: '泵', primitives: [{ primitive: 'NOPE' }] }), /未知图元/)
  assert.throws(() => defineGalleryItem({ code: 'x', category: '泵', primitives: [] }), /至少需要一个图元/)
  assert.throws(() => defineGalleryItem({ code: 'x', category: '泵', primitives: [{ primitive: 'RECT' }], animations: [{ kind: 'NOPE' }] }), /未知图库动画/)
})

test('图库注册表按分类检索与统计', () => {
  const gallery = createGallery([{ code: 'p1', category: '泵', primitives: [{ primitive: 'ELLIPSE' }], bindings: ['running'] }])
  gallery.define({ code: 'v1', category: '阀门', primitives: [{ primitive: 'POLYGON' }] })
  assert.equal(gallery.summary().total, 2)
  assert.equal(gallery.summary().categories, 2)
  assert.deepEqual(gallery.byCategory('泵').map((item) => item.code), ['p1'])
  assert.throws(() => gallery.define({ code: 'p1', category: '泵', primitives: [{ primitive: 'RECT' }] }), /已存在/)
})

test('实例化：关联变量即可使用，未声明/缺失绑定报错', () => {
  const gallery = createGallery()
  gallery.define({
    code: 'fan',
    category: '风机',
    primitives: [{ primitive: 'ELLIPSE' }],
    animations: [{ kind: 'ROTATE', trigger: 'running' }],
    bindings: ['running', 'speed']
  })
  const instance = gallery.instantiate('fan', { running: 'FAN1.run', speed: 'FAN1.speed' })
  assert.equal(instance.code, 'fan')
  assert.equal(instance.bindings.running, 'FAN1.run')
  assert.equal(instance.animations[0].kind, 'ROTATE')
  assert.throws(() => gallery.instantiate('fan', { running: 'x' }), /缺少图库绑定：speed/)
  assert.throws(() => gallery.instantiate('fan', { running: 'x', speed: 'y', extra: 1 }), /未声明的图库绑定：extra/)
  assert.throws(() => gallery.instantiate('nope', {}), /图库素材不存在/)
})

test('目录摘要统计图元、控件与图库分类数量', () => {
  const summary = catalogSummary()
  assert.ok(summary.primitives >= 12)
  assert.ok(summary.controls >= 15)
  assert.ok(summary.baseControls >= 6)
  assert.ok(summary.dataControls >= 5)
  assert.ok(summary.galleryCategories >= 30)
})

test('综合场景：图元 + 控件 + 图库素材构成画面', () => {
  const gallery = createGallery()
  // 带功能逻辑与动画的图库素材：仅需关联变量即可使用
  gallery.define({
    code: 'reactor',
    name: '反应釜',
    category: '化工',
    primitives: [
      { primitive: 'ROUND_RECT', geometry: { x: 0, y: 0, width: 80, height: 120, radius: 8 } },
      { primitive: 'TEXT', geometry: { x: 10, y: 130 } }
    ],
    animations: [{ kind: 'COLOR', trigger: 'level' }],
    bindings: ['tag', 'level'],
    logic: 'level>80 ? "alarm" : "normal"'
  })
  const instance = gallery.instantiate('reactor', { tag: 'R101', level: 'R101.level' })
  assert.equal(instance.bindings.tag, 'R101')
  // 画面另用基础控件与复杂控件
  assert.equal(describeControl('TREE').group, 'BASE')
  assert.equal(describeControl('BAIDU_GIS').group, 'DATA')
  // 图元构成
  assert.equal(describePrimitive('POLYGON').label, '多边形')
})
