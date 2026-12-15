import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { collectDxfItems, importDxf, inspectDxf, validateCadFile, MAX_CAD_FILE_BYTES } from '../frontend/graphics/cad-import/index.mjs'
import { validateScene } from '../../scada-kernel/frontend/graphics/scene.mjs'
const fixture = readFileSync(new URL('../frontend/graphics/cad-import/example.dxf',import.meta.url),'utf8')
const dxf = (entities, blocks = '') => `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`
const line = (layer = '0', handle = 'A') => `0\nLINE\n5\n${handle}\n8\n${layer}\n10\n0\n20\n0\n11\n10\n21\n20\n`
const insert = name => `0\nINSERT\n8\nBLOCK_LAYER\n2\n${name}\n10\n100\n20\n200\n41\n2\n42\n3\n50\n90\n`
const block = (name, body) => `0\nBLOCK\n2\n${name}\n70\n0\n10\n0\n20\n0\n${body}0\nENDBLK\n`
const errorCode = code => error => error.code === code

test('真实 DXF 导入为编辑对象，单位、handle、Y 翻转和原坐标可追溯', () => {
  const result = importDxf(fixture)
  assert.equal(result.units.code,4)
  assert.equal(result.units.name,'毫米')
  assert.deepEqual(result.document,validateScene(result.document))
  const [shape] = result.document.shapes
  assert.equal(result.sources[shape.id].handle,'10A')
  assert.equal(result.sources[shape.id].original.vertices[1].y,50)
  assert.ok(shape.points[0].y > shape.points[1].y)
  assert.ok(result.document.shapes.some(shape => shape.kind === 'text' && shape.text === 'Example'))
  assert.ok(result.warnings.length)
})
test('图层检查与选择不导入其他图层；空选择拒绝', () => {
  assert.deepEqual(inspectDxf(fixture).layers.map(x => x.name),['PIPES','EQUIPMENT','LABELS'])
  const result = importDxf(fixture,{ layers:['PIPES'] })
  assert.equal(result.document.shapes.length,1)
  assert.equal(Object.values(result.sources)[0].layer,'PIPES')
  assert.throws(() => importDxf(fixture,{ layers:[] }),errorCode('empty'))
})
test('块旋转、缩放和图层继承在世界坐标矩阵中保留', () => {
  const result = importDxf(dxf(insert('Demo'),block('Demo',line())),{ layers:['BLOCK_LAYER'] })
  assert.equal(result.document.shapes.length,1)
  const source = Object.values(result.sources)[0]
  assert.deepEqual(source.blockPath,['Demo'])
  assert.equal(source.layer,'BLOCK_LAYER')
  assert.ok(Math.abs(source.matrix[1]-2)<1e-9)
  assert.ok(Math.abs(source.matrix[2]+3)<1e-9)
  assert.equal(source.matrix[4],100)
  assert.equal(source.matrix[5],200)
})
test('bulge 弧保留曲率而非只连接端点', () => {
  const entity = '0\nLWPOLYLINE\n8\nCURVE\n90\n2\n70\n0\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n'
  const result = importDxf(dxf(entity))
  const shape = result.document.shapes[0]
  assert.ok(shape.points.length>2)
  assert.ok(shape.height>1)
})
test('ARC 跨零角与圆曲线拆分后仍满足每对象64点', () => {
  const arc = '0\nARC\n8\nCURVE\n10\n0\n20\n0\n40\n10\n50\n350\n51\n10\n'
  const result = importDxf(dxf(arc))
  assert.ok(result.document.shapes[0].points.length >= 3)
  const circles = importDxf(fixture,{layers:['EQUIPMENT']})
  assert.ok(circles.document.shapes.every(s => s.points.length<=64))
})
test('对象超限不能默默丢弃；按图层可完成导入', () => {
  const text = dxf(Array.from({length:501},(_,i) => line(i === 0 ? 'KEEP' : 'OTHER',String(i))).join(''))
  assert.throws(() => importDxf(text),errorCode('objectLimit'))
  assert.equal(importDxf(text,{layers:['KEEP']}).document.shapes.length,1)
})
test('循环块和非法画布拒绝', () => {
  assert.throws(() => importDxf(dxf(insert('Demo'),block('Demo',insert('Demo')))),errorCode('blockRecursion'))
  assert.throws(() => importDxf(fixture,{width:8193}),errorCode('canvasSize'))
})
test('接受 DWG 文件；同步 DXF API 拒绝二进制、错误扩展名及空文件', () => {
  assert.doesNotThrow(() => validateCadFile({name:'plan.dwg',size:100}))
  assert.throws(() => validateCadFile({name:'plan.json',size:100}),errorCode('invalidExtension'))
  assert.throws(() => validateCadFile({name:'plan.dxf',size:MAX_CAD_FILE_BYTES+1}),errorCode('fileSize'))
  assert.throws(() => importDxf('AC1032'),errorCode('binaryUnsupported'))
  assert.throws(() => importDxf('AutoCAD Binary DXF'),errorCode('binaryUnsupported'))
  assert.throws(() => importDxf(''),errorCode('empty'))
  assert.throws(() => importDxf('not a drawing'),errorCode('invalidDxf'))
  assert.throws(() => importDxf(dxf('')),errorCode('empty'))
})
test('不支持实体显式警告，不将其当作可编辑对象', () => {
  const result = importDxf(dxf(line()+'0\nPOINT\n8\nOTHER\n10\n1\n20\n1\n'))
  assert.ok(result.warnings.some(w => w.includes('POINT')))
  assert.equal(result.document.shapes.length,1)
})
test('块基点偏移、阵列间距及缺块警告均可观测', () => {
  const shiftedBlock = block('Demo',line()).replace('10\n0\n20\n0\n','10\n5\n20\n7\n')
  const arrayInsert = insert('Demo')+'70\n2\n71\n1\n44\n30\n'
  const result = importDxf(dxf(arrayInsert,shiftedBlock))
  assert.equal(result.document.shapes.length,2)
  const [a,b] = Object.values(result.sources)
  assert.ok(Math.abs(a.matrix[4]-121)<1e-9)
  assert.ok(Math.abs(a.matrix[5]-190)<1e-9)
  assert.ok(Math.abs(b.matrix[5]-a.matrix[5]-30)<1e-9)
  const missing = importDxf(dxf(line()+insert('Absent')))
  assert.ok(missing.warnings.some(w => w.includes('Absent')))
})
test('超深块与巨大阵列在展开前拒绝', () => {
  const blocks = Array.from({length:18},(_,i) => block(`B${i}`,i === 17 ? line() : insert(`B${i+1}`))).join('')
  assert.throws(() => importDxf(dxf(insert('B0'),blocks)),errorCode('blockRecursion'))
  const array = insert('Demo')+'70\n10001\n'
  assert.throws(() => importDxf(dxf(array,block('Demo',line()))),errorCode('expansionLimit'))
})

// ---- 标准图幅识别：一套图纸拆成多张 ----
//
// 真实工艺图的模型空间里并排放着十几张 A1 图框；整张铺到一个 16:9 画布会缩成
// 一条细线。图幅识别只依赖几何（不依赖图层名），并且必须能穿透图框所在的块。
const sheetLine = (x1, y1, x2, y2, handle) => `0\nLINE\n5\n${handle}\n8\nSHEET\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`
const sheetText = (x, y, text, handle) => `0\nTEXT\n5\n${handle}\n8\nTITLE\n10\n${x}\n20\n${y}\n40\n20\n1\n${text}\n`
const sheetFrame = (x, y, width = 841, height = 594) =>
  sheetLine(x, y, x + width, y, 'B' + x) +
  sheetLine(x, y + height, x + width, y + height, 'T' + x) +
  sheetLine(x, y, x, y + height, 'L' + x) +
  sheetLine(x + width, y, x + width, y + height, 'R' + x)
const sheetBlock = (name, body) => `0\nBLOCK\n2\n${name}\n70\n0\n10\n0\n20\n0\n${body}0\nENDBLK\n`
const sheetInsert = (name, x, y) => `0\nINSERT\n8\nSHEET\n2\n${name}\n10\n${x}\n20\n${y}\n`

test('inspectDxf 按几何识别两张 A1 图幅，并读出标题与图号', () => {
  const body =
    sheetFrame(0, 0) + sheetFrame(1000, 0) +
    sheetText(300, 300, '（胺化反应工段）', 't1') + sheetText(320, 300, '1002', 'n1') +
    sheetText(1300, 300, '（三元酸冷缩合）', 't2') + sheetText(1320, 300, '2003', 'n2')
  const sheets = inspectDxf(dxf(body)).sheets
  assert.deepEqual(
    sheets.map(({ title, number, minX, maxX }) => ({ title, number, minX, maxX })),
    [
      { title: '（胺化反应工段）', number: '1002', minX: 0, maxX: 841 },
      { title: '（三元酸冷缩合）', number: '2003', minX: 1000, maxX: 1841 }
    ]
  )
  assert.ok(sheets.every((sheet) => sheet.entityCount >= 6))
})

test('图框与标题栏在 BLOCK 里也能识别，INSERT 平移后坐标正确', () => {
  const blocks = sheetBlock('A1', sheetFrame(0, 0))
  const sheets = inspectDxf(dxf(sheetInsert('A1', 0, 0) + sheetInsert('A1', 1000, 0), blocks)).sheets
  assert.deepEqual(
    sheets.map(({ minX, maxX, name }) => ({ minX, maxX, name })),
    [
      { minX: 0, maxX: 841, name: '图幅 1' },
      { minX: 1000, maxX: 1841, name: '图幅 2' }
    ]
  )
})

test('collectDxfItems 默认仍守 500 上限，底图模式可显式放开', () => {
  const text = dxf(Array.from({ length: 501 }, (_, index) => sheetLine(index, 0, index, 10, String(index))).join(''))
  assert.throws(() => collectDxfItems(text), errorCode('objectLimit'))
  assert.equal(collectDxfItems(text, { maxObjects: Infinity }).items.length, 501)
})
