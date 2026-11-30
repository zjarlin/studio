// 物模型「名称 → 标识」的派生契约。钉住三件事：
//   1. 中文名称按拼音派生 camelCase 键（`温度` → `wenDu`），不再写死 `temperature`；
//   2. 新建文档的示例属性键也走同一条规则（否则中文界面会冒出英文键）；
//   3. 已落库（`keyLocked`）的行，标题再改也不重算 —— 那是「标识只读」的落点；
//      新建草稿（`lockKeys: false`）里的行不锁，改名称时标识跟着走。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildThingModelDocument,
  createPropertyRow,
  keyForTitle,
  modelKeyOfDocument,
  modelKeyOfTitle,
  newThingModelDocument,
  parseThingModelRows,
  syncRowKey,
} from '../frontend/views/iot/assembly/thing-model/thingModelDocument.ts'

test('模型标题转拼音标识', () => {
  assert.equal(modelKeyOfTitle('设备模型'), 'sheBeiMoXing')
  assert.equal(modelKeyOfTitle('三相电表'), 'sanXiangDianBiao')
  assert.equal(modelKeyOfTitle('power meter'), 'powerMeter')
  assert.equal(modelKeyOfTitle(''), '')
  assert.equal(modelKeyOfTitle('   '), '')
  // 纯符号没有可用字母：返回空串由调用方给文案，不编 untitled。
  assert.equal(modelKeyOfTitle('℃'), '')
})

test('模型标识取自文档标题，而不是文件名或外部传参', () => {
  const document = JSON.stringify({ title: '设备模型', properties: {}, actions: {}, events: {} })
  assert.equal(modelKeyOfDocument(document), 'sheBeiMoXing')
  // 坏文档不给假键（校验另有出口），返回空串。
  assert.equal(modelKeyOfDocument('{'), '')
  assert.equal(modelKeyOfDocument(''), '')
})

test('新建文档的示例属性键由属性名派生', () => {
  const parsed = parseThingModelRows(newThingModelDocument('设备模型', '温度'))
  assert.deepEqual(parsed.properties.map((row) => [row.key, row.title]), [['wenDu', '温度']])
  // 派生不出键时不留半条属性（空键会被文档丢掉，留一行空壳会让表格与 JSON 不一致）。
  assert.deepEqual(parseThingModelRows(newThingModelDocument('设备模型', '℃')).properties, [])
})

test('同名属性按序号去重', () => {
  assert.equal(keyForTitle('温度', []), 'wenDu')
  assert.equal(keyForTitle('温度', ['wenDu']), 'wenDu2')
  assert.equal(keyForTitle('温度', ['wenDu', 'wenDu2']), 'wenDu3')
})

test('未锁定的行随标题重算，已锁定的行不动', () => {
  const draft = createPropertyRow()
  draft.title = '温度'
  assert.equal(syncRowKey(draft, []), true)
  assert.equal(draft.key, 'wenDu')
  // 再改成同名：没有变化，不产生 wenDu2。
  assert.equal(syncRowKey(draft, ['wenDu']), false)
  draft.title = '压力'
  assert.equal(syncRowKey(draft, ['wenDu']), true)
  assert.equal(draft.key, 'yaLi')

  // 已落库：`keyLocked` 由 parse 置位，标题改了键也不改。
  const stored = parseThingModelRows(JSON.stringify({ title: 'm', properties: { wenDu: { title: '温度' } } }))
    .properties[0]
  stored.title = '压力'
  assert.equal(syncRowKey(stored, []), false)
  assert.equal(stored.key, 'wenDu')
})

test('名称为空的未锁定行保留临时键，不会被从文档里丢掉', () => {
  // 「加一行 → 切到 JSON → 切回来」必须无损：洁空名称不能让行消失，
  // 否则用户填了一半的表格在切换视图后少一行（而且没有任何提示）。
  const rows = parseThingModelRows(JSON.stringify({ title: '设备模型', properties: {}, actions: {}, events: {} }))
  const draft = createPropertyRow('property')
  rows.properties.push(draft)
  assert.equal(syncRowKey(draft, []), false)
  assert.equal(draft.key, 'property')
  const document = JSON.parse(buildThingModelDocument(rows))
  assert.deepEqual(Object.keys(document.properties), ['property'])
})

test('新建草稿解析出的行不锁定：改名称时标识跟着派生', () => {
  // 新建组件/新建模型时，文档里的键是本平台第一次生成，还没进过库 —— 没有任何点位引用它。
  // 若按「已落库」锁定，用户把示例属性 `温度` 改名成「出水压力」会看到标识仍是 `wenDu`,
  // 于是以为标识那一列坏了（真实浏览器里就是这么暴露出来的）。
  const document = JSON.stringify({ title: '设备模型', properties: { wenDu: { title: '温度' } } })
  const draft = parseThingModelRows(document, { lockKeys: false })
  assert.equal(draft.properties[0].keyLocked, false)
  draft.properties[0].title = '出水压力'
  assert.equal(syncRowKey(draft.properties[0], []), true)
  assert.equal(draft.properties[0].key, 'chuShuiYaLi')
  // 同一个文档按「已落库」解析：键锁死，改名不重算。
  const stored = parseThingModelRows(document)
  assert.equal(stored.properties[0].keyLocked, true)
  assert.equal(syncRowKey(stored.properties[0], []), false)
  assert.equal(stored.properties[0].key, 'wenDu')
})

test('发布文档用派生出来的键，且不含 keyLocked 这类界面状态', () => {
  const rows = parseThingModelRows(JSON.stringify({ title: '设备模型', properties: {}, actions: {}, events: {} }))
  const row = createPropertyRow()
  row.title = '出水压力'
  syncRowKey(row, [])
  rows.properties.push(row)
  const document = JSON.parse(buildThingModelDocument(rows))
  assert.deepEqual(Object.keys(document.properties), ['chuShuiYaLi'])
  assert.equal(document.properties.chuShuiYaLi.keyLocked, undefined)
})
