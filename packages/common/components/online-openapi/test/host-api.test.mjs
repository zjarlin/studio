import assert from 'node:assert/strict'
import test from 'node:test'
import { validateApiContent as runtimeValidate } from '../../../../../lib/biz/scada/src/main/resources/scada-runtime/assets.mjs'
import { validateApiContent } from '../frontend/api-content.mjs'
import { hostApiRequest, validateApiVariables } from '../frontend/host-api.mjs'
const get = { transport: 'host', method: 'GET', url: '/iot/items/{{id}}', params: '{{params}}' }
test('multipart声明仅宿主POST且不接受data模板或blob响应', () => {
    for (const validate of [validateApiContent, runtimeValidate]) {
        const upload = { transport: 'host', method: 'POST', url: '/upload', requestType: 'multipart', params: '{{params}}' }
        assert.equal(validate(upload), true)
        assert.equal(validate({ ...get, requestType: 'json' }), true)
        for (const invalid of [
            { ...upload, method: 'GET' }, { ...upload, data: null }, { ...upload, data: '{{data}}' },
            { ...upload, responseType: 'blob' }, { ...upload, requestType: null },
            { method: 'POST', url: 'https://example.test/upload', requestType: 'multipart' }
        ]) assert.throws(() => validate(invalid))
    }
})
test('下载响应只能显式声明为宿主GET，浏览器与Node保存校验一致', () => {
    for (const validate of [validateApiContent, runtimeValidate]) {
        assert.equal(validate({ ...get, responseType: 'blob' }), true)
        assert.equal(validate({ ...get, responseType: 'json' }), true)
        assert.throws(() => validate({ ...get, responseType: null }), /响应/)
        assert.throws(() => validate({ ...get, responseType: 'arraybuffer' }), /响应/)
        assert.throws(() => validate({ ...get, method: 'POST', responseType: 'blob' }), /GET/)
        assert.throws(() => validate({ method: 'GET', url: 'https://example.test/file', responseType: 'blob' }), /外部/)
        assert.throws(() => validate({ method: 'GET', url: 'https://example.test/file', responseType: 'json' }), /外部/)
    }
})
test('宿主GET占位符只编码一次并保留params JSON类型', () => {
    assert.deepEqual(hostApiRequest(get, { id: 'a b', params: { page: 2, enabled: true, tags: ['a', 'b'] } }), {
        method: 'get', url: '/iot/items/a%20b', params: { page: 2, enabled: true, tags: ['a', 'b'] }
    })
})
test('POST data不被当成客户端配置且不执行表达式', () => {
    const data = { url: 'https://evil.test', headers: { Authorization: 'spoof' }, value: 3 }
    assert.deepEqual(hostApiRequest({ transport: 'host', method: 'POST', url: '/save', data: '{{data}}' }, { data }), {
        method: 'post', url: '/save', data
    })
    assert.throws(() => hostApiRequest(get, { id: 'x' }), /变量缺失/)
})
for (const url of ['https://evil.test', '//evil.test', '/\\evil.test', '/a/../secret', '/%2e%2e/secret', '/%252fsecret', '/a#secret']) {
    test(`宿主声明和运行态一致拒绝地址 ${url}`, () => {
        const content = { ...get, url }
        assert.throws(() => validateApiContent(content))
        assert.throws(() => runtimeValidate(content))
    })
}
test('声明拒绝凭据配置，运行态拒绝原型与非JSON变量', () => {
    for (const extra of [{ headers: { Authorization: 'x' } }, { body: '{}' }, { data: '{}' }, { baseURL: 'https://evil.test' }]) {
        assert.throws(() => validateApiContent({ ...get, ...extra }))
        assert.throws(() => runtimeValidate({ ...get, ...extra }))
    }
    assert.throws(() => validateApiVariables({ fn() { } }))
    assert.throws(() => validateApiVariables(JSON.parse('{"__proto__":{}}')))
    assert.throws(() => hostApiRequest(get, { id: '../secret', params: {} }))
    assert.equal(runtimeValidate(get), true)
})
