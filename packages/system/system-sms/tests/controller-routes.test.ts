/**
 * `/system/sms*` 的 `@Controller` 声明式路由：**真实请求**走完整链路。
 *
 * 这条用例守的不是文档字段（那份在 `route-metadata.test.ts`），而是
 * `installControllers` 把注解表翻成路由之后，请求能不能真的到达 Service、参数
 * 有没有按 `@RequestQuery` / `@RequestBody(mode)` / `@PathVariable` 取对，
 * 以及失败分支（缺参数、坏 JSON、通道选错）是否仍与旧协议同一句话。
 *
 * ## 为什么用假 Service 而不是 sql.js
 *
 * 被验证的是**路由层**：路由存在、HTTP 方法对、参数从哪来、通道判据在不在。
 * Service 的业务语义在 `sms-read.test.ts` / `sms-write.test.ts` 那里有独立夹具。
 * 这里只记下「路由层把什么交给了 Service」，让「正则是 `@RequestBody('text')` 还是
 * `('crud-write')`」这类改错一眼可见。
 *
 * ## 覆盖点
 *
 * - 正：`page` 的 `pageNo`/`pageSize`/条件、`get` 的 `id`、`create` 的三通道、
 *   `send-sms` 的严格通道、四条匿名回调、两条手写读不读查询参数；
 * - 负：无上下文 401、缺 `id` 的 `get` 400、`?pageNo=` 空串 400、
 *   `POST list-by-condition` 空体给 `{}`（不是 400）、`send-sms` 裸 `text/plain` 400、
 *   不存在的回调路径 404、`log` 没有 `send-sms` 404。
 */
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'

import { ROUTE_CONTEXT, type AnyElysia } from '@zjarlin/platform-http/backend'
import {
  smsCallbackHttpPlugin,
  smsChannelHttpPlugin,
  smsLogHttpPlugin,
  smsTemplateHttpPlugin,
} from '../backend/route.ts'
import type { SmsReadService } from '../backend/service/sms-read.ts'
import type { SmsService } from '../backend/service/sms-service.ts'
import type { SmsWriteService } from '../backend/service/sms-write.ts'

/** 一条 `HttpContext`：`/system/sms*` 的端点除四条匿名回调外都要主体。 */
const CONTEXT: HttpContext = {
  principal: { userId: 1, userType: 1, tenantId: '0', permissions: [], roles: [] },
  visitTenantId: '0',
}

/** 带 `ROUTE_CONTEXT` 的请求；`context` 传 `null` 表示匿名（测 401）。 */
function withContext(path: string, init: RequestInit = {}, context: HttpContext | null = CONTEXT): Request {
  const request = new Request(`http://localhost${path}`, init)
  if (context !== null) {
    ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  }
  return request
}

/**
 * 记录一次 Service 调用的形状：`{ 方法, 参数 }`。
 *
 * 用数组按序收而不是 `toHaveBeenCalledWith`：一段请求可能跨多个 Service 调用
 * （`list-by-condition` 只调一次、`send-sms` 调一次），顺序本身就是断言。
 */
type Call = { readonly method: string; readonly args: readonly unknown[] }

function fixture() {
  const calls: Call[] = []
  const read = {
    findPage: async (...args: unknown[]) => {
      calls.push({ method: 'findPage', args })
      return { list: [], total: '0' }
    },
    findOne: async (...args: unknown[]) => {
      calls.push({ method: 'findOne', args })
      return null
    },
    findSimpleList: async (...args: unknown[]) => {
      calls.push({ method: 'findSimpleList', args })
      return []
    },
    findListByCondition: async (...args: unknown[]) => {
      calls.push({ method: 'findListByCondition', args })
      return []
    },
  } as unknown as SmsReadService
  const write = {
    create: async (...args: unknown[]) => {
      calls.push({ method: 'create', args })
      return {}
    },
    upsert: async (...args: unknown[]) => {
      calls.push({ method: 'upsert', args })
      return {}
    },
    update: async (...args: unknown[]) => {
      calls.push({ method: 'update', args })
      return 1
    },
    delete: async (...args: unknown[]) => {
      calls.push({ method: 'delete', args })
      return true
    },
    deleteList: async (...args: unknown[]) => {
      calls.push({ method: 'deleteList', args })
      return true
    },
  } as unknown as SmsWriteService
  const sms = {
    findEnabledChannels: async (...args: unknown[]) => {
      calls.push({ method: 'findEnabledChannels', args })
      return []
    },
    send: async (...args: unknown[]) => {
      calls.push({ method: 'send', args })
      return '1'
    },
  } as unknown as SmsService
  return { read, write, sms, calls }
}

function hostOf(app: AnyElysia): AnyElysia {
  return new Elysia().use(app)
}

describe('@Controller 路由：/system/sms-channel', () => {
  test('page：pageNo / pageSize 与条件逐个进 Service；缺省是 1/10', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const response = await host.handle(withContext('/system/sms-channel/page?pageNo=2&pageSize=10&status=1'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ list: [], total: '0' })
    expect(calls).toEqual([
      { method: 'findPage', args: ['smsChannel', 2, 10, { status: ['1'] }] },
    ])

    calls.length = 0
    await host.handle(withContext('/system/sms-channel/page'))
    expect(calls[0]).toEqual({ method: 'findPage', args: ['smsChannel', 1, 10, {}] })
  })

  test('page 的坏参数仍是 400：空 pageNo、重复键都拒绝', async () => {
    const { read, write, sms } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const empty = await host.handle(withContext('/system/sms-channel/page?pageNo=&pageSize=10'))
    expect(empty.status).toBe(400)
    const repeated = await host.handle(withContext('/system/sms-channel/page?pageNo=1&pageNo=2'))
    expect(repeated.status).toBe(400)
  })

  test('get：缺 id 是 400、id 进 findOne；?id=abc 也是 400', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const ok = await host.handle(withContext('/system/sms-channel/get?id=7'))
    expect(ok.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'findOne', args: ['smsChannel', '7'] })

    expect((await host.handle(withContext('/system/sms-channel/get'))).status).toBe(400)
    expect((await host.handle(withContext('/system/sms-channel/get?id=abc'))).status).toBe(400)
  })

  test('渠道的两条手写读不读查询参数：same 两次调用且都回 []', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    await host.handle(withContext('/system/sms-channel/simple-list?code=ALIYUN&status=0'))
    await host.handle(withContext('/system/sms-channel/list-all-simple?pageNo=2&pageSize=1'))
    expect(calls.map((call) => call.method)).toEqual(['findEnabledChannels', 'findEnabledChannels'])
  })

  test('channel 没有 SIMPLE_LIST 别名：/list、/list-all、/list-simple 是 404', async () => {
    const { read, write, sms } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))
    for (const alias of ['list', 'list-all', 'list-simple']) {
      expect((await host.handle(withContext(`/system/sms-channel/${alias}`))).status).toBe(404)
    }
  })

  test('五条写：create/upsert/update 的请求体走宽容通道，text/plain 也 200；空体 400', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const created = await host.handle(withContext('/system/sms-channel/create', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"code":"ALIYUN"}',
    }))
    expect(created.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'create', args: ['smsChannel', CONTEXT, { code: 'ALIYUN' }] })

    const empty = await host.handle(withContext('/system/sms-channel/create', { method: 'POST' }))
    expect(empty.status).toBe(400)

    const updated = await host.handle(withContext('/system/sms-channel/update', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"id":"1"}',
    }))
    expect(updated.status).toBe(200)

    const bad = await host.handle(withContext('/system/sms-channel/update', {
      method: 'PUT',
      body: '{oops',
    }))
    expect(bad.status).toBe(400)
  })

  test('delete 的 id 与 delete-list 的重复 ids 都进 Service；逗号不是分隔符（400）', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const removed = await host.handle(withContext('/system/sms-channel/delete?id=3', { method: 'DELETE' }))
    expect(removed.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'delete', args: ['smsChannel', '3'] })

    calls.length = 0
    const list = await host.handle(withContext('/system/sms-channel/delete-list?ids=3&ids=4', { method: 'DELETE' }))
    expect(list.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'deleteList', args: ['smsChannel', ['3', '4']] })

    const comma = await host.handle(withContext('/system/sms-channel/delete-list?ids=3,4', { method: 'DELETE' }))
    expect(comma.status).toBe(400)
  })

  test('list-by-condition（POST）：空体 / null 折 {}（宽容通道），非对象是 400「请求必须是 JSON 对象」', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const empty = await host.handle(withContext('/system/sms-channel/list-by-condition', { method: 'POST' }))
    expect(empty.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'findListByCondition', args: ['smsChannel', {}] })

    calls.length = 0
    const literalNull = await host.handle(withContext('/system/sms-channel/list-by-condition', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'null',
    }))
    expect(literalNull.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'findListByCondition', args: ['smsChannel', {}] })

    const notObject = await host.handle(withContext('/system/sms-channel/list-by-condition', {
      method: 'POST',
      body: '[]',
    }))
    expect(notObject.status).toBe(400)
    const notObjectBody: unknown = await notObject.json()
    expect(notObjectBody).toMatchObject({ message: '请求必须是 JSON 对象' })

    const badJson = await host.handle(withContext('/system/sms-channel/list-by-condition', {
      method: 'POST',
      body: '{oops',
    }))
    expect(badJson.status).toBe(400)
    const badJsonBody: unknown = await badJson.json()
    expect(badJsonBody).toMatchObject({ message: 'JSON 格式非法' })
  })

  test('鉴权：无上下文 401；带上下文才 200', async () => {
    const { read, write, sms } = fixture()
    const host = hostOf(smsChannelHttpPlugin(read, write, sms))

    const denied = await host.handle(withContext('/system/sms-channel/page', {}, null))
    expect(denied.status).toBe(401)
    const allowed = await host.handle(withContext('/system/sms-channel/page'))
    expect(allowed.status).toBe(200)
  })
})

describe('@Controller 路由：/system/sms-template 与 /system/sms-log', () => {
  test('template 的 send-sms 走严格通道：JSON 200、text/plain 400、空体 400', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsTemplateHttpPlugin(read, write, sms))

    const ok = await host.handle(withContext('/system/sms-template/send-sms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"templateCode":"T1"}',
    }))
    expect(ok.status).toBe(200)
    expect(calls[0]).toEqual({ method: 'send', args: [CONTEXT, { templateCode: 'T1' }] })

    const plain = await host.handle(withContext('/system/sms-template/send-sms', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"templateCode":"T1"}',
    }))
    expect(plain.status).toBe(400)
    const empty = await host.handle(withContext('/system/sms-template/send-sms', { method: 'POST' }))
    expect(empty.status).toBe(400)
  })

  test('template 的六个别名都进 findSimpleList；名单与顺序一致', async () => {
    const { read, write, sms, calls } = fixture()
    const host = hostOf(smsTemplateHttpPlugin(read, write, sms))
    const aliases = ['simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple']
    for (const alias of aliases) {
      const response = await host.handle(withContext(`/system/sms-template/${alias}?status=1`))
      expect(response.status).toBe(200)
    }
    expect(calls.map((call) => call.method)).toEqual(Array.from({ length: 6 }, () => 'findSimpleList'))
    expect(calls.every((call) => call.args[0] === 'smsTemplate')).toBe(true)
    expect(calls.every((call) => JSON.stringify(call.args[1]) === JSON.stringify({ status: ['1'] }))).toBe(true)
  })

  test('log 六个别名同理；log 没有 send-sms（404）', async () => {
    const { read, write, calls } = fixture()
    const host = hostOf(smsLogHttpPlugin(read, write))
    for (const alias of ['simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple']) {
      expect((await host.handle(withContext(`/system/sms-log/${alias}`))).status).toBe(200)
    }
    expect(calls.every((call) => call.args[0] === 'smsLog')).toBe(true)
    expect((await host.handle(withContext('/system/sms-log/send-sms', { method: 'POST' }))).status).toBe(404)
  })
})

describe('@Controller 路由：/system/sms/callback', () => {
  test('四条回调匿名可访问、都回 true；第五条 404', async () => {
    const host = hostOf(smsCallbackHttpPlugin())
    for (const provider of ['aliyun', 'tencent', 'huawei', 'qiniu']) {
      const response = await host.handle(withContext(`/system/sms/callback/${provider}`, { method: 'POST' }, null))
      expect(response.status).toBe(200)
      expect(await response.json()).toBe(true)
    }
    expect((await host.handle(withContext('/system/sms/callback/nope', { method: 'POST' }, null))).status).toBe(404)
  })
})
