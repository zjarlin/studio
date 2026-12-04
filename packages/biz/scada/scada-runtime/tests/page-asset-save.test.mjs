import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageDataStore } from '../frontend/project-assets/pageDataProvider.ts'

const source = 'system_tenant'
const group = [
  { id: 'query', symbol: 'page-query-bar', config: { source } },
  { id: 'table', symbol: 'page-asset-table', config: { source } },
  { id: 'form', symbol: 'page-asset-form', config: { source } }
]

const option = {
  column: [
    { prop: 'id', addDisplay: false, editDisabled: true },
    { prop: 'name', rules: [{ required: true }] },
    { prop: 'contactName' },
    { prop: 'packageId', writeProp: 'tenantPackageId', emptyValue: null },
    { prop: 'accountCount', type: 'number' },
    { prop: 'expireTime', type: 'datetime' },
    { prop: 'status', type: 'select', value: 0, dicData: [{ label: '关闭', value: 0 }], rules: [{ required: true }] },
    { prop: 'createTime', type: 'datetime', addDisabled: true, editDisabled: true }
  ],
  writePath: { create: '/system/tenant/create', update: '/system/tenant/update' }
}

function fixture(service) {
  const store = createPageDataStore({
    metadata: async () => ({ option }),
    page: async () => ({ list: [], total: 0 }),
    ...service
  })
  store.register(group)
  const action = (nodeId, action, payload) => store.runAction({
    nodeId, kind: 'action', params: { source, action, payload }
  })
  return { action, store }
}

test('租户编辑可只改联系人，空日期写 null，业务套餐键可清空，审计时间不回写', async () => {
  const writes = []
  let reloaded = 0
  const { action, store } = fixture({
    update: async (_kind, data) => { writes.push(data) },
    page: async () => {
      reloaded++
      return { list: [{ id: '9223372036854775806', contactName: '同事' }], total: 1 }
    }
  })

  const row = {
    id: '9223372036854775806', name: '测试租户', accountCount: 100,
    packageId: '8123793777171582976', status: 0, createTime: '2026-11-30 11:47:29.3271'
  }
  await action('table', 'edit', { row })
  const draft = store.getState('form').form
  assert.equal(draft.values.packageId, row.packageId)
  await action('form', 'submit', { values: { ...draft.values, contactName: '同事', packageId: '' } })

  assert.deepEqual(writes, [{
    id: row.id, name: row.name, contactName: '同事', tenantPackageId: null,
    accountCount: 100, expireTime: null, status: '0'
  }])
  assert.equal(store.getState('form').form.visible, false)
  assert.equal(reloaded, 1)
  assert.equal(store.getState('table').rows[0].contactName, '同事')
})

test('租户新增采用默认状态，失败保留可重试草稿，保存中不重复写', async () => {
  const writes = []
  let settle
  const { action, store } = fixture({
    create: async (_kind, data) => {
      writes.push(data)
      if (writes.length === 1) {
        await new Promise((_resolve, reject) => { settle = reject })
      }
    }
  })

  await action('table', 'create')
  const { values } = store.getState('form').form
  assert.equal(values.status, '0')
  assert.ok(!Object.hasOwn(values, 'id'))

  const payload = { values: { ...values, name: '新租户', packageId: '8123793777171582976', expireTime: '2099-02-19 17:14:16.3271' } }
  const first = action('form', 'submit', payload)
  const duplicate = action('form', 'submit', payload)
  await duplicate
  assert.equal(writes.length, 1)
  assert.equal(store.getState('form').form.saving, true)
  settle(new Error('保存失败'))
  await first

  const failed = store.getState('form').form
  assert.equal(failed.visible, true)
  assert.equal(failed.error, '保存失败')
  assert.equal(failed.values.name, '新租户')
  assert.equal(failed.values.packageId, '8123793777171582976')

  await action('form', 'submit', { values: failed.values })
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], {
    name: '新租户', contactName: '', tenantPackageId: '8123793777171582976',
    accountCount: null, expireTime: '2099-02-19T17:14:16.3271', status: '0'
  })
  assert.equal(store.getState('form').form.visible, false)
})
