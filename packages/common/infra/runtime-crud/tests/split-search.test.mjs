import test from 'node:test'
import assert from 'node:assert/strict'
import { childLabelOf, expandedKeysOf, isSearchKeyword, searchTree, splitSearchOf } from '../frontend/split-search.mjs'

/** 与字典那条登记逐字同形。 */
const split = () => ({
  resource: 'dict_type',
  labelProp: 'name',
  valueProp: 'type',
  filterProp: 'dictType',
  query: { deleted: 0 },
  search: { parent: ['name'], child: ['label'], minLength: 1, limit: 50 }
})

/**
 * 桩服务：按 `params` 里的 `__like` 键返回预置结果，并记下每次请求。
 *
 * 真实后端 `page()` 的多个 `prop__like` 之间是 AND，所以「一侧多个字段」必须发
 * 多次请求再合并 —— 这份桩把「哪个字段返回什么」直接摊开，测试才好断言请求形状。
 */
function stubService(answers) {
  const calls = []
  const service = {
    async page(code, params) {
      calls.push({ code, params })
      for (const [key, value] of Object.entries(params)) {
        if (!key.endsWith('__like') && !key.endsWith('__in')) continue
        const answer = answers[`${code}:${key}`]
        if (answer === undefined) continue
        const list = typeof answer === 'function' ? answer(value) : answer
        if (list) return { list, total: list.length }
      }
      return { list: [], total: 0 }
    }
  }
  return { calls, service }
}

test('split.search 没声明（或某一侧为空）＝这张表没有左树搜索', () => {
  assert.equal(splitSearchOf({ resource: 'a' }), null)
  assert.equal(splitSearchOf({ resource: 'a', search: { parent: [], child: [] } }), null)
  assert.equal(splitSearchOf({ resource: 'a', search: { parent: 'name' } }), null, '字符串不是字段清单')
  const parsed = splitSearchOf({ search: { parent: ['name'], child: ['label'] } })
  assert.deepEqual(parsed, { parent: ['name'], child: ['label'], minLength: 1, limit: 50, placeholder: '' })

  // 字段名会拼成 `name__like`：不合法的标识符不能进来（会变成后端不认识的查询键）。
  assert.deepEqual(splitSearchOf({ search: { parent: ['name', 'bad key', 'a;b', '__like'], child: ['label'] } }).parent, ['name'])

  // 只搜父表或只搜子表都是合法的（搜类型名 / 搜条目各是一种需求）。
  assert.deepEqual(splitSearchOf({ search: { parent: ['name'] } }).child, [])
  assert.deepEqual(splitSearchOf({ search: { child: ['label'] } }).parent, [])

  // 非正数/非整数回落到默认值：`limit: 0` 会让搜索永远「没有结果」。
  const odd = splitSearchOf({ search: { parent: ['name'], minLength: 0, limit: 0 } })
  assert.equal(odd.minLength, 1)
  assert.equal(odd.limit, 50)
})

test('关键词长度不够就发 0 个请求', async () => {
  const { calls, service } = stubService({})
  assert.deepEqual(await searchTree(service, { resource: 'dict_data', split: split(), keyword: '   ' }), [])
  assert.deepEqual(await searchTree(service, { resource: 'dict_data', split: split(), keyword: '' }), [])
  assert.equal(calls.length, 0)

  const strict = split()
  strict.search.minLength = 2
  assert.equal(isSearchKeyword(splitSearchOf(strict), 'I'), false)
  assert.equal(isSearchKeyword(splitSearchOf(strict), 'Io'), true)
  // 空白不计入长度，也不会被当成关键词发给后端。
  assert.equal(isSearchKeyword(splitSearchOf(strict), '  I  '), false)
})

test('同一关键词同时搜父表 name 与子表 label，两侧命中取并集', async () => {
  const tree = split()
  const { calls, service } = stubService({
    'dict_type:name__like': [{ type: 'iot_unit', name: 'IoT 物模型单位' }],
    'dict_data:label__like': [
      { id: 11, dictType: 'common_status', label: '未处理', value: '0' },
      // 父节点自己也被 `name__like` 命中，子项仍要挂上去（并集，不是二选一）。
      { id: 12, dictType: 'iot_unit', label: 'IoT 未处理单位', value: 'x' }
    ],
    'dict_type:type__in': [{ type: 'common_status', name: '通用状态' }]
  })
  const nodes = await searchTree(service, { resource: 'dict_data', split: tree, base: { deleted: 0 }, keyword: 'IoT', rowKey: 'id' })

  // 父表请求只带父表字段，子表请求带右表资源与 option.base。
  const parentCall = calls.find((call) => call.code === 'dict_type')
  assert.deepEqual(parentCall.params, { deleted: 0, name__like: 'IoT', pageNo: 1, pageSize: 50, orderBy: 'name' })
  const childCall = calls.find((call) => call.code === 'dict_data')
  assert.deepEqual(childCall.params, { deleted: 0, label__like: 'IoT', pageNo: 1, pageSize: 50 })

  // 父表 `like` 没命中的归属（common_status）由一次 `valueProp__in` 补拉，避免空壳节点。
  const backfill = calls.find((call) => call.params.type__in !== undefined)
  assert.deepEqual(backfill.params, { deleted: 0, type__in: 'common_status', pageNo: 1, pageSize: 1 })

  assert.deepEqual(nodes.map((node) => node.value).sort(), ['p:common_status', 'p:iot_unit'])
  const iot = nodes.find((node) => node.value === 'p:iot_unit')
  assert.equal(iot.name, 'IoT 物模型单位')
  assert.deepEqual(iot.children.map((child) => child.value), ['c:iot_unit:12'])
  assert.equal(childLabelOf(iot.children[0]), 'IoT 未处理单位', '子节点显示被搜中的那个字段')

  const status = nodes.find((node) => node.value === 'p:common_status')
  assert.equal(status.name, '通用状态', '补拉回来的父节点用真名，不是编码')
  assert.equal(status.orphan, undefined)
  assert.deepEqual(status.children.map((child) => child.value), ['c:common_status:11'])
})

test('同一子项被多个字段命中只出现一次；父项重复命中只出现一个节点', async () => {
  const tree = split()
  tree.search.child = ['label', 'value']
  const row = { id: 11, dictType: 'common_status', label: '未处理', value: '0' }
  const { service } = stubService({
    'dict_data:label__like': [row],
    'dict_data:value__like': [row],
    'dict_type:type__in': [{ type: 'common_status', name: '通用状态' }]
  })
  const nodes = await searchTree(service, { resource: 'dict_data', split: tree, keyword: '0' })
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].children.length, 1, 'label 与 value 同时命中同一行，只挂一个子节点')
  assert.equal(childLabelOf(nodes[0].children[0]), '未处理', '按声明顺序，label 排在 value 前面')
})

test('子项归属的父行已被逻辑删除时仍可见（用编码兜底），不会静默消失', async () => {
  const { service } = stubService({
    'dict_data:label__like': [{ id: 11, dictType: 'gone_type', label: '孤儿项' }]
    // `dict_type:type__in` 故意不配置 = 补拉回 0 行
  })
  const nodes = await searchTree(service, { resource: 'dict_data', split: split(), keyword: '孤儿' })
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].value, 'p:gone_type')
  assert.equal(nodes[0].name, 'gone_type', '父行取不到时用编码当名字')
  assert.equal(nodes[0].orphan, true)
  assert.deepEqual(nodes[0].children.map((child) => child.value), ['c:gone_type:11'])
})

test('没填主键/归属的行直接丢掉：挂不上去的行点了也没意义', async () => {
  const { service } = stubService({
    'dict_data:label__like': [
      { id: '', dictType: 'common_status', label: '无主键' },
      { id: 12, dictType: '', label: '无归属' },
      { id: 13, dictType: 'common_status', label: '正常' }
    ],
    'dict_type:type__in': [{ type: 'common_status', name: '通用状态' }]
  })
  const nodes = await searchTree(service, { resource: 'dict_data', split: split(), keyword: 'x' })
  assert.deepEqual(nodes.map((node) => node.value), ['p:common_status'])
  assert.deepEqual(nodes[0].children.map((child) => child.value), ['c:common_status:13'])
})

test('命中带子项的父节点默认展开', async () => {
  const { service } = stubService({
    'dict_type:name__like': [{ type: 'a', name: 'A' }, { type: 'b', name: 'B' }],
    'dict_data:label__like': [{ id: 1, dictType: 'b', label: 'B1' }]
  })
  const nodes = await searchTree(service, { resource: 'dict_data', split: split(), keyword: 'B' })
  assert.deepEqual(expandedKeysOf(nodes), ['p:b'])
  assert.equal(childLabelOf({ matchedProp: '', label: 'x' }), '', '没有匹配字段时不给文本（父表那一行的标签由 labelProp 决定）')
})
