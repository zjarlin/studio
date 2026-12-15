import assert from 'node:assert/strict'
import test from 'node:test'
import { metadataContext, metadataParameters, prepareMetadataDraft } from '../frontend/metadata-assistant.mjs'

const code = 'sample'
const form = {
  code, table: 'sample_table', id: 'id', menu: { name: '示例' }, permissions: { read: 'custom.read' },
  option: { base: { hidden: 'private' }, column: [
    { prop: 'id', label: '编号', storage: { type: 'long', generate: true } },
    { prop: 'name', label: '原名', storage: { column: 'name_text' }, dicUrl: 'private', rules: [{ min: 2 }] }
  ] }
}
const text = JSON.stringify(form)

test('显示名称补丁不改字段顺序、路由权限、其它规则或低频配置', () => {
  const { doc, fields } = prepareMetadataDraft(text, { code, fields: [{ prop: 'name', label: '姓名' }] })
  const expected = structuredClone(form)
  expected.option.column[1].label = '姓名'
  assert.deepEqual(doc, expected)
  assert.equal(fields, 1)
})

test('从空白登记产生结构化表单、主键、菜单、权限开关和字段校验', () => {
  const result = prepareMetadataDraft('{}', {
    code, table: 'sample_table', id: 'key', title: '示例', tenantColumn: 'tenant_id',
    permissions: { read: true, delete: false }, menu: { name: '示例', path: 'sample', parentPath: '/infra' },
    fields: [
      { prop: 'key', label: '编号', visible: false, storage: { column: 'id', type: 'long' } },
      { prop: 'name', label: '姓名', required: true, requiredMessage: '请输入姓名', requiredTrigger: 'change',
        search: true, searchOperator: 'like', editDisplay: false, width: 180, span: 12 }
    ]
  }, true)
  assert.equal(result.doc.option.rowKey, 'key')
  assert.equal(result.doc.option.title, '示例')
  assert.equal(result.doc.menu.parentPath, '/infra')
  assert.deepEqual(result.permissions, { read: true, delete: false })
  assert.equal(result.doc.option.column[0].hide, true)
  assert.deepEqual(result.doc.option.column[1].rules, [{ required: true, message: '请输入姓名', trigger: 'change' }])
  assert.equal(result.doc.option.column[1].editDisplay, false)
})

test('不接受跨资源、重复、越界、无效映射或请求配置，也不允许部分写入', () => {
  for (const patch of [
    { code: 'other' }, { id: 'missing' }, { tenantColumn: 'id' }, { table: 'bad table' },
    { permissions: { read: 'custom' } }, { fields: [{ prop: 'id', dicUrl: 'url' }] },
    { fields: [{ prop: 'id', label: '新' }, { prop: 'id', width: 12 }] },
    { fields: [{ prop: 'name', span: 25 }] }, { fields: [{ prop: 'extra' }] },
    { fields: [{ prop: '__proto__', label: '测试' }] }, { menu: { path: '../invalid' } }
  ]) assert.throws(() => prepareMetadataDraft(text, { code, ...patch }))
  assert.equal(text, JSON.stringify(form))
  assert.equal(metadataParameters.additionalProperties, false)
  assert.equal(metadataParameters.properties.fields.items.additionalProperties, false)
})

test('上下文只投影结构，列表授权不能作为登记权限，也不传字典、请求地址及嵌套对象', () => {
  const doc = structuredClone(form)
  doc.option.column[0].label = { secret: 'private' }
  const context = metadataContext(doc)
  assert.equal(context.permissions.read, true)
  assert.doesNotMatch(JSON.stringify(context), /private|custom.read/)
  assert.equal(metadataContext({ ...doc, permissions: { read: true } }).permissions, undefined)
})
