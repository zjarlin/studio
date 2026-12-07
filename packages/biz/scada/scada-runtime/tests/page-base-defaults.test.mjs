// 登记的静态过滤（`option.base`）必须在画布这条链路上真的生效。
//
// 判据来自 Avue 那条路径已有一条同名用例（`runtime-crud/tests/controller.test.mjs`
// 的「`option.base` 是页面事实」）：每次查询都带上、新建时并进提交体、更新时不带。
// 画布这条路此前整条丢掉它，于是同一份登记在两条渲染路径上给出**不同的行**，
// 而两边都显示「成功」—— 39 张表有 `deleted` 列，其中 20 张无库默认值，
// 邮件三页恰好都没有这一列，所以第三批验收看不到它。
//
// 这里断言的是**发给 service 的请求体**，不是中间状态：`declaredBase` 算对了
// 但没进 `params` 时，界面症状与「登记里没有 base」完全一样。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPageDataStore, seedPageWidgets, toCanvasPageData } from '../frontend/project-assets/pageDataProvider.ts'
import { collectLayoutChildren } from '../frontend/project-assets/layoutWidgets.ts'

/** 一个只记录请求的 service：不碰网络、不碰 Vue。 */
function recordingService(metadata) {
    const calls = []
    return {
        calls,
        page(kind, params) {
            calls.push({ call: 'page', kind, params })
            return Promise.resolve({ list: [], total: 0 })
        },
        metadata(kind) {
            calls.push({ call: 'metadata', kind })
            return Promise.resolve(metadata)
        },
        categories() {
            return Promise.resolve([])
        },
        create(kind, data, config) {
            calls.push({ call: 'create', kind, data, config })
            return Promise.resolve({})
        },
        update(kind, data, config) {
            calls.push({ call: 'update', kind, data, config })
            return Promise.resolve({})
        },
        remove(kind, id, config) {
            calls.push({ call: 'remove', kind, id, config })
            return Promise.resolve()
        }
    }
}

/** 一条登记声明，形状与 `/runtime-crud/<code>/metadata` 的响应一致。 */
const ALERT_CONFIG_METADATA = {
    code: 'iot_alert_config',
    option: {
        title: '告警配置',
        base: { deleted: 0 },
        column: [
            { prop: 'id', label: '编号', type: 'input' },
            { prop: 'name', label: '配置名称', type: 'input' }
        ]
    },
    permissions: { read: true, create: true, update: true, delete: true }
}

const TABLE = { id: 'table', symbol: 'page-asset-table', config: { source: 'iot_alert_config' } }

test('登记里的 base 进了列表请求，且用户条件能覆盖它', async () => {
    const service = recordingService(ALERT_CONFIG_METADATA)
    const store = createPageDataStore(service)
    store.register([TABLE])

    await store.ensure('table')
    const first = service.calls.filter((call) => call.call === 'page').at(-1)
    assert.equal(first.params.deleted, 0, '登记声明的 deleted: 0 必须进查询串')

    // 用户显式搜索 `deleted: 1`（回收站视图）：用户的输入优先，与 Avue 的
    // `{...search, ...base}` 同一条顺序。
    await store.handle({
        nodeId: 'table',
        kind: 'query',
        params: { source: 'iot_alert_config', query: { deleted: 1 } }
    })
    const second = service.calls.filter((call) => call.call === 'page').at(-1)
    assert.equal(second.params.deleted, 1, '用户条件必须能覆盖登记里的静默默认')
})

test('新建时把 base 并进提交体，更新时不带', async () => {
    const service = recordingService(ALERT_CONFIG_METADATA)
    const store = createPageDataStore(service)
    store.register([TABLE])
    await store.ensure('table')

    // 提交前必须先打开表单：`submit` 只在表单可见时生效（防止后台重复提交）。
    // 这也与界面上的真实顺序一致 —— 用户点「新增」→ 填表 → 点保存。
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: { source: 'iot_alert_config', action: 'create' }
    })
    // 新建：过滤值是「这一页的事实」，不提交它，建出来的行立刻被自己的条件藏起来。
    // 表单未打开时 `submit` 按设计直接忽略；先走与界面按钮相同的 `create` 动作。
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: { source: 'iot_alert_config', action: 'create' }
    })
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: {
            source: 'iot_alert_config',
            action: 'submit',
            payload: { values: { name: '一级告警' } }
        }
    })
    const created = service.calls.filter((call) => call.call === 'create').at(-1)
    // 判据只钉 `base` 这一半：表单本身会把每个字段铺一个空串（`formDefaults`），
    // 那是既有的整表单提交形状，与这一位无关。
    assert.equal(created.data.deleted, 0, '新建必须带上登记的静态过滤')
    assert.equal(created.data.name, '一级告警')

    // 更新：不把「当前页的范围」写进别的行（与 Avue 的 `createBody()` 同一条判据）。
    // 编辑同样先进入表单（带行），再提交 —— `id` 由表单携带，不从提交体里猜。
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: { source: 'iot_alert_config', action: 'edit', payload: { row: { id: 7 } } }
    })
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: {
            source: 'iot_alert_config',
            action: 'edit',
            payload: { row: { id: 7, name: '原值' } }
        }
    })
    await store.runAction({
        nodeId: 'table',
        kind: 'action',
        params: {
            source: 'iot_alert_config',
            action: 'submit',
            payload: { values: { name: '改过的' } }
        }
    })
    const updated = service.calls.filter((call) => call.call === 'update').at(-1)
    assert.equal(updated.data.deleted, undefined, '更新不该把页面范围写进别的行')
    assert.equal(updated.data.name, '改过的')
    assert.equal(updated.data.id, 7)
})

test('登记里没有 base 时，请求里也不凭空造一个', async () => {
    const service = recordingService({
        code: 'mail_account',
        option: { title: '邮件账号', column: [{ prop: 'mail', label: '邮箱' }] },
        permissions: { read: true, create: true, update: true, delete: true }
    })
    const store = createPageDataStore(service)
    store.register([
        { id: 'table', symbol: 'page-asset-table', config: { source: 'mail_account' } }
    ])
    await store.ensure('table')
    const call = service.calls.filter((item) => item.call === 'page').at(-1)
    assert.equal(call.params.deleted, undefined)
    assert.deepEqual(Object.keys(call.params).sort(), ['pageNo', 'pageSize'])
})

test('画布布局的查询栏拿到登记字段，查询和翻页保留声明的模糊条件', async () => {
    const source = 'example_role'
    const service = recordingService({
        code: source,
        option: {
            column: [
                { prop: 'name', label: '名称', search: true, searchOperator: 'like' },
                { prop: 'status', label: '状态', search: true, searchOperator: 'eq' }
            ]
        }
    })
    const nodes = [{ id: 'layout', symbol: 'page-crud-layout', config: { source } }]
    const store = createPageDataStore(service)
    await seedPageWidgets(store, nodes, collectLayoutChildren(nodes))

    const { sourceDescriptor } = toCanvasPageData(store)['layout::query']
    assert.deepEqual(sourceDescriptor.queryFields.map((field) => field.key), ['name', 'status'])
    assert.equal(service.calls.filter((entry) => entry.call === 'metadata').length, 1)

    await store.handle({
        nodeId: 'layout::query', kind: 'query', params: { source, query: { name: ' 管理 ', status: 0 } }
    })
    await store.handle({
        nodeId: 'layout::table', kind: 'query', params: { source, pageNo: 2, pageSize: 10 }
    })
    assert.deepEqual(service.calls.filter((entry) => entry.call === 'page').at(-1).params, {
        pageNo: 2, pageSize: 10, name__like: '管理', status: 0
    })

    await store.handle({ nodeId: 'layout::query', kind: 'reset', params: { source } })
    assert.deepEqual(service.calls.filter((entry) => entry.call === 'page').at(-1).params, {
        pageNo: 1, pageSize: 10
    })
})
