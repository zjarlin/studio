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
  sameThingModelDocument,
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

test('编辑组件时的「改没改」判定：乱序/服务端回写的 id 都不算改', () => {
  const left = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    properties: { dianLiu: { title: '电流', type: 'number' }, dianYa: { title: '电压', type: 'number' } },
  })
  // 键顺序不同 + 服务端回写了 id：语义同一份，再发布一版只会多出空版本。
  const right = JSON.stringify({
    id: 'urn:iot:model:123',
    title: '三相电表',
    properties: { dianYa: { title: '电压', type: 'number' }, dianLiu: { title: '电流', type: 'number' } },
    '@type': 'tm:ThingModel',
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
  })
  assert.equal(sameThingModelDocument(left, right), true)

  // 取消默认值 / 改单位 / 加减属性都是真改动。
  const withDefault = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    properties: { dianLiu: { title: '电流', type: 'number', unit: 'A' } },
  })
  const withoutUnit = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    properties: { dianLiu: { title: '电流', type: 'number' } },
  })
  assert.equal(sameThingModelDocument(withDefault, withoutUnit), false)

  // 枚举顺序有意义：同一组取值换个顺序必须算改动。
  const enumOne = JSON.stringify({ properties: { state: { enum: ['a', 'b'] } } })
  const enumTwo = JSON.stringify({ properties: { state: { enum: ['b', 'a'] } } })
  assert.equal(sameThingModelDocument(enumOne, enumTwo), false)

  // 坏文档不能当成「没改」：那样会把用户刚打坏的内容静默丢掉。
  assert.equal(sameThingModelDocument('{', left), false)
  assert.equal(sameThingModelDocument(left, ''), false)
})

test('编辑组件的往返判定：空段落补齐与数字字符串归一都不算改', () => {
  // 库里旧文档常常没有 actions / events 段，编辑器回写时会补成 {}；
  // 数值列在网格里是文本，回写后 `minimum: 0` 变成数字 0。这些都不是「用户的改动」。
  const stored = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    properties: { dianLiu: { title: '电流', type: 'number', minimum: 0 } }
  })
  const afterEditor = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    description: '',
    properties: { dianLiu: { title: '电流', type: 'number', minimum: 0 } },
    actions: {},
    events: {}
  })
  assert.equal(sameThingModelDocument(stored, afterEditor), true)

  // 真改了单位：必须判为改动，否则保存会丢掉这次编辑。
  const withUnit = JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '三相电表',
    properties: { dianLiu: { title: '电流', type: 'number', minimum: 0, unit: 'A' } },
    actions: {},
    events: {}
  })
  assert.equal(sameThingModelDocument(stored, withUnit), false)
})

test('编辑器往返有损时不谎称「没改」：宁可多出一版也不吞用户编辑', () => {
  // 手写 JSON 里的 `minimum: "0"` 是字符串；网格把它归一成数字 0。
  // 若只比「往返后形态」，这两份会被判成相同 —— 而用户真正改了别的地方时就丢了编辑。
  const stored = JSON.stringify({ title: '电表', properties: { a: { type: 'number', minimum: '0' } } })
  const roundTripped = JSON.stringify({ title: '电表', properties: { a: { type: 'number', minimum: 0 } } })
  assert.equal(sameThingModelDocument(stored, roundTripped), false)

  // 但在「没改」的正常路径上（两份都是编辑器写出的形态）仍然不误报。
  const current = JSON.stringify({ title: '电表', properties: { a: { type: 'number', minimum: 0 } } })
  assert.equal(sameThingModelDocument(current, roundTripped), true)
})
