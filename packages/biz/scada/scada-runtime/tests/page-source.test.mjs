// 页面数据来源契约。钉住六件事：
//   1. `product` / `device` 仍走 `iot-*` 专用端点（左树右表、分类树这些既有语义不变）；
//   2. 其它合法标识走 `runtime-crud/<code>`，等于「任何登记过的资源都能当来源」；
//   3. 非法标识收敛成空串，由调用方回落默认值，绝不拼出一个奇怪的端点；
//   4. 通用资源没有分类维度，宿主要能据此判断「不发这个请求」，而不是打一次必然 404；
//   5. 写路径可以由资产指到**已存在的业务端点**（读走登记、写走业务端点）：
//      `/system/user` 要算密码摘要、`/system/dept` 要维护 `leaf_flag`，
//      让 `runtime-crud` 再写一遍就是第二条写路径；
//   6. 写路径只认站内绝对路径 —— `//host` 与 `http://` 会让宿主的鉴权头与租户头
//      一起丢掉，症状是「保存 401」而配置里看不出哪里错。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    IOT_PAGE_SOURCES,
    isIotPageSource,
    normalizePageSource,
    normalizeWritePath,
    pageSourceEndpoint,
    pageSourceHasCategories,
    pageSourceRowKey,
    pageSourceWritePath
} from '../shared/page-source.mjs'

test('内置来源原样保留', () => {
    assert.deepEqual([...IOT_PAGE_SOURCES], ['product', 'device'])
    for (const source of IOT_PAGE_SOURCES) {
        assert.equal(normalizePageSource(source), source)
        assert.equal(isIotPageSource(source), true)
    }
})

test('任意合法资源标识都能当来源', () => {
    // 这几个是真实登记在 runtime_resource 里的编码；写成 `select` 属性会被内核判非法，
    // 所以契约层必须接受「名单之外」的标识。
    for (const code of ['system_user', 'system_role', 'system_post', 'dict_type', 'runtime_resource']) {
        assert.equal(normalizePageSource(code), code)
        assert.equal(isIotPageSource(code), false)
    }
})

test('首尾空白被裁掉，带空白的来源不会被当成另一个资源', () => {
    assert.equal(normalizePageSource('  system_user  '), 'system_user')
    assert.equal(normalizePageSource('\tdevice\n'), 'device')
})

test('非法标识收敛成空串，不抛出也不猜测', () => {
    // 空值形态：调用方据此回落自己的默认值。
    for (const value of [undefined, null, '', '   ']) {
        assert.equal(normalizePageSource(value), '')
    }
    // 形状非法：数字开头、带路径分隔符、带空格、超长、SQL 片段。
    for (const value of [
        '1user',
        '../system_user',
        'system/user',
        'system user',
        'system-user',
        'a'.repeat(200),
        "system_user'; DROP TABLE runtime_resource; --"
    ]) {
        assert.equal(normalizePageSource(value), '', String(value))
    }
})

test('端点形状：内置来源打 iot，其余打 runtime-crud', () => {
    assert.deepEqual(pageSourceEndpoint('device'), {
        kind: 'iot',
        code: 'device',
        page: '/iot/device/page',
        // `iot-*` 没有元数据端点：留空串，调用方据此跳过请求而不是打 404。
        metadata: '',
        categories: '/iot/device-category/tree',
        create: '/iot/device/create',
        update: '/iot/device/update',
        remove: '/iot/device/delete'
    })
    assert.deepEqual(pageSourceEndpoint('system_user'), {
        kind: 'resource',
        code: 'system_user',
        page: '/runtime-crud/system_user/page',
        // 通用资源的列/表单定义只此一家：登记表里的 `option.column`。
        metadata: '/runtime-crud/system_user/metadata',
        // 通用资源没有分类树：留空串，调用方据此跳过请求。
        categories: '',
        create: '/runtime-crud/system_user/create',
        update: '/runtime-crud/system_user/update',
        remove: '/runtime-crud/system_user/delete'
    })
})

test('非法来源拼端点直接报错，而不是拼出半个路径', () => {
    assert.throws(() => pageSourceEndpoint(''), /来源不合法/)
    assert.throws(() => pageSourceEndpoint('system user'), /来源不合法/)
    assert.throws(() => pageSourceEndpoint(undefined), /来源不合法/)
})

test('分类维度只属于内置来源', () => {
    assert.equal(pageSourceHasCategories('product'), true)
    assert.equal(pageSourceHasCategories('device'), true)
    assert.equal(pageSourceHasCategories('system_user'), false)
    assert.equal(pageSourceHasCategories(''), false)
})

test('行主键：配置优先，未配置按来源给默认值', () => {
    assert.equal(pageSourceRowKey('device', 'deviceId'), 'deviceId')
    assert.equal(pageSourceRowKey('device', '  '), 'id')
    assert.equal(pageSourceRowKey('system_user'), 'id')
})

test('写路径：三个动作各自可覆盖，未覆盖的返回 undefined（走 runtime-crud）', () => {
    const config = {
        writePath: {
            create: '/system/post/create',
            update: '/system/post/update',
            remove: '/system/post/delete?id={id}'
        }
    }
    assert.deepEqual(pageSourceWritePath(config, 'create'), { path: '/system/post/create', method: 'POST' })
    assert.deepEqual(pageSourceWritePath(config, 'update'), { path: '/system/post/update', method: 'PUT' })
    assert.deepEqual(pageSourceWritePath(config, 'remove', 42), {
        path: '/system/post/delete?id=42',
        method: 'DELETE'
    })
    // 只声明新增：另外两个动作没有写路径，调用方据此回落 `runtime-crud`。
    assert.equal(pageSourceWritePath({ writePath: { create: '/a' } }, 'update'), undefined)
    assert.equal(pageSourceWritePath({}, 'create'), undefined)
    assert.equal(pageSourceWritePath(undefined, 'create'), undefined)
})

test('写路径：`{id}` 缺主键时当场报错，不拼出半条 URL', () => {
    const config = { writePath: { remove: '/system/post/delete?id={id}' } }
    assert.throws(() => pageSourceWritePath(config, 'remove'), /需要主键/)
    assert.throws(() => pageSourceWritePath(config, 'remove', ''), /需要主键/)
    assert.throws(() => pageSourceWritePath(config, 'remove', null), /需要主键/)
    // 主键要编码：雪花号是十进制串，但字符串主键可能是任意文本。
    assert.equal(
        pageSourceWritePath(config, 'remove', ' a/b ').path,
        '/system/post/delete?id=%20a%2Fb%20'
    )
})

test('写路径：只认站内绝对路径，协议相对与带 scheme 的一律忽略', () => {
    // `//evil` 与 `http://…` 都不是站内路径：放行会让宿主的鉴权头与租户头一起丢掉。
    assert.equal(normalizeWritePath({ create: '//evil/create' }), undefined)
    assert.equal(normalizeWritePath({ create: 'http://evil/create' }), undefined)
    assert.equal(normalizeWritePath({ create: 'relative/create' }), undefined)
    // 三项各自独立判：坏的丢掉，好的保留。
    assert.deepEqual(
        normalizeWritePath({ create: '//evil', update: '/system/post/update', remove: '' }),
        { update: { path: '/system/post/update', method: 'PUT' } }
    )
    assert.equal(normalizeWritePath({}), undefined)
    assert.equal(normalizeWritePath(null), undefined)
    assert.equal(normalizeWritePath('not-an-object'), undefined)
})

test('写路径：对象写法可显式给动词，动词不在白名单就整条丢掉', () => {
    assert.deepEqual(normalizeWritePath({ create: { path: '/system/post/upsert', method: 'post' } }), {
        create: { path: '/system/post/upsert', method: 'POST' }
    })
    assert.equal(normalizeWritePath({ create: { path: '/a', method: 'PATCH' } }), undefined)
    assert.equal(normalizeWritePath({ create: { method: 'POST' } }), undefined)
    // 默认动词逐条钉住：删除是 DELETE，其余不是。
    const defaults = normalizeWritePath({ create: '/a', update: '/b', remove: '/c' })
    assert.equal(defaults.create.method, 'POST')
    assert.equal(defaults.update.method, 'PUT')
    assert.equal(defaults.remove.method, 'DELETE')
})
