import assert from 'node:assert/strict'
import test from 'node:test'
import { validateApiContent } from '../../../components/online-openapi/frontend/api-content.mjs'
import { hostApiRequest } from '../../../components/online-openapi/frontend/host-api.mjs'
import { createController, initialState } from '../frontend/controller.mjs'
import { RUNTIME_CRUD_SOURCE_APIS, createRuntimeCrudSourceService } from '../frontend/source-assets.mjs'

const ok = { code: 'resource', option: { rowKey: 'id' }, permissions: { read: true, create: true, update: true, delete: true } }

test('五类声明方法/路径固定，资源只经编码参数传输，响应保持原状', async () => {
    const requests = []
    const response = { option: { column: [{ prop: 'name', dicData: [{ label: '本地', value: 1 }] }] }, permissions: { read: true } }
    const service = createRuntimeCrudSourceService(async (code, variables) => { requests.push({ code, variables }); return response })
    const resource = '设备 空间'
    for (const asset of RUNTIME_CRUD_SOURCE_APIS) assert.equal(validateApiContent(asset.content), true)
    assert.equal(await service.metadata(resource), response)
    await service.page(resource, { pageNo: 2 })
    await service.create(resource, { name: '中文' })
    await service.update(resource, { name: '中文' })
    await service.remove(resource, 7)
    // 适配层只校验、不编码：调用方传裸值，编码由 `hostApiRequest` 的占位符替换做**一次**。
    // 这条断言钉住的是「交给 invokeApi 的就是裸值」——早先它被编码过一次，
    // 再叠上占位符的编码就成了 `%25E8…`，被 `validateHostPath` 判成转义分隔符。
    const bare = '设备 空间'
    assert.deepEqual(requests, [
        { code: 'runtime_crud_metadata', variables: { resource: bare } },
        { code: 'runtime_crud_page', variables: { resource: bare, params: { pageNo: 2 } } },
        { code: 'runtime_crud_create', variables: { resource: bare, data: { name: '中文' } } },
        { code: 'runtime_crud_update', variables: { resource: bare, data: { name: '中文' } } },
        { code: 'runtime_crud_delete', variables: { resource: bare, params: { id: 7 } } }
    ])
})

test('五条声明经真实 hostApiRequest 解析后只编码一次，中文与空格的资源名能发出去', () => {
    // 端到端对拍：把适配层实际传出的 variables 喂给**生产同一份** `hostApiRequest`。
    // 双重编码会在这里当场炸（`%25` 被判为转义分隔符），不必等浏览器预览。
    const requests = []
    const service = createRuntimeCrudSourceService(async (code, variables) => {
        requests.push({ code, variables })
        return {}
    })
    const byCode = new Map(RUNTIME_CRUD_SOURCE_APIS.map((asset) => [asset.code, asset.content]))
    return (async () => {
        await service.metadata('设备 空间')
        await service.page('设备 空间', { pageNo: 1, pageSize: 10 })
        await service.create('设备 空间', { name: '中文' })
        await service.update('设备 空间', { name: '中文' })
        await service.remove('设备 空间', 7)
        const resolved = requests.map(({ code, variables }) => hostApiRequest(byCode.get(code), variables))
        assert.deepEqual(
            resolved.map((item) => item.url),
            [
                '/runtime-crud/%E8%AE%BE%E5%A4%87%20%E7%A9%BA%E9%97%B4/metadata',
                '/runtime-crud/%E8%AE%BE%E5%A4%87%20%E7%A9%BA%E9%97%B4/page',
                '/runtime-crud/%E8%AE%BE%E5%A4%87%20%E7%A9%BA%E9%97%B4/create',
                '/runtime-crud/%E8%AE%BE%E5%A4%87%20%E7%A9%BA%E9%97%B4/update',
                '/runtime-crud/%E8%AE%BE%E5%A4%87%20%E7%A9%BA%E9%97%B4/delete'
            ]
        )
        // 每个 URL 里字符 `%` 只作为编码前缀出现，不存在 `%25`（双重编码的指纹）。
        for (const item of resolved) assert.doesNotMatch(item.url, /%25/i)
        assert.deepEqual(resolved[1].params, { pageNo: 1, pageSize: 10 })
        assert.deepEqual(resolved[2].data, { name: '中文' })
    })()
})

test('路径穿越、控制字符与非往返编码均明确拒绝，且不触达 invokeApi', async () => {
    let calls = 0
    const service = createRuntimeCrudSourceService(async () => { calls++; return ok })
    for (const code of ['a/b', '%2F', '..', '', 'a\u0000b']) {
        await assert.rejects(service.metadata(code), /资源必须是单一、未编码的路径段/)
    }
    assert.equal(calls, 0)
    // 中文与空格是合法资源名：编码由适配层统一做，调用方只传裸值。
    await service.metadata('设备 空间')
    assert.equal(calls, 1)
})

test('动态字典（dicUrl）拒绝，不静默清空也不伪造', async () => {
    const service = createRuntimeCrudSourceService(async () => ({ option: { group: [{ column: [{ dicUrl: '/dict' }] }] } }))
    await assert.rejects(service.metadata('a'), /动态字典尚未登记API映射：option.group.0.column.0.dicUrl/)
})

test('abort 后不再触达 invokeApi', async () => {
    let calls = 0
    const controller = new AbortController()
    const service = createRuntimeCrudSourceService(async () => { calls++; return ok }, controller.signal)
    controller.abort()
    await assert.rejects(service.page('a', {}))
    assert.equal(calls, 0)
})

test('原controller与沙箱服务组合保留查询/分页、cleanRow、403及资源切换晚响应', async () => {
    const calls = []
    let finish
    const service = createRuntimeCrudSourceService(async (code, variables) => {
        calls.push({ code, variables })
        if (variables.resource === 'late') return new Promise(resolve => { finish = resolve })
        if (variables.resource === 'forbidden') throw new Error('HTTP 403')
        if (code === 'runtime_crud_metadata') return { ...ok, code: variables.resource }
        if (code === 'runtime_crud_page') return { list: [{ id: 1, name: variables.resource }], total: 21 }
        return true
    })
    const state = initialState(), controller = createController(service, state, { failed: 'failed', invalid: 'invalid', denied: 'denied', missingId: 'id' })
    const late = controller.select('late')
    await controller.select('current')
    finish({ ...ok, code: 'late', option: { rowKey: 'id' } })
    await late
    assert.equal(state.rows[0].name, 'current')
    await controller.search({ name: '中文', $internal: true })
    await controller.current(2)
    assert.deepEqual(calls.at(-1).variables.params, { name: '中文', pageNo: 2, pageSize: 10 })
    await controller.update({ id: 1, name: '新', $index: 2 }, 0)
    assert.deepEqual(calls.find(call => call.code === 'runtime_crud_update').variables.data, { id: 1, name: '新' })
    await controller.select('forbidden')
    assert.equal(state.error, 'HTTP 403')
    controller.dispose()
})
