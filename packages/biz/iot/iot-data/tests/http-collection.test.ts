import { describe, expect, test } from 'bun:test'
import { createHttpDeviceCollection } from '../frontend/standalone/http-collection.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('createHttpDeviceCollection', () => {
  test('page 走 GET、剥信封、保留 total', async () => {
    const calls: string[] = []
    const collection = createHttpDeviceCollection({
      baseUrl: '/admin-api/',
      fetcher: async (input) => {
        calls.push(String(input))
        return jsonResponse({ code: 0, data: { list: [{ id: '1', attributeKey: 'a', attributeValue: '1', uploadTime: '' }], total: '1' } })
      }
    })
    const page = await collection.page({ pageNo: 1, pageSize: 10, deviceId: 'dev 1' })
    expect(calls[0]).toBe('/admin-api/iot/device-data/page?pageNo=1&pageSize=10&deviceId=dev%201')
    expect(page.total).toBe(1)
    expect(page.list[0]?.id).toBe('1')
  })

  test('get 与 list 的请求形状', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    const collection = createHttpDeviceCollection({
      fetcher: async (input, init) => {
        seen.push({ url: String(input), init })
        return jsonResponse({ code: 200, data: [] })
      }
    })
    await collection.get(7)
    await collection.list?.({ deviceId: 'd1', attributeKey: 'temp' })
    expect(seen[0]?.url).toBe('/iot/device-data/get?id=7')
    expect(seen[1]?.url).toBe('/iot/device-data/list-by-condition')
    expect(seen[1]?.init?.method).toBe('POST')
    expect(JSON.parse(String(seen[1]?.init?.body))).toEqual({ pageNo: 1, pageSize: 100000, deviceId: 'd1', attributeKey: 'temp' })
  })

  test('get 的空 data 归一成 undefined', async () => {
    const collection = createHttpDeviceCollection({
      fetcher: async () => jsonResponse({ code: 0, data: null })
    })
    expect(await collection.get(9)).toBeUndefined()
  })

  test('业务失败码转成异常；HTTP 失败也抛错', async () => {
    const failing = createHttpDeviceCollection({
      fetcher: async () => jsonResponse({ code: 500, msg: '数据库不可用' })
    })
    await expect(failing.page({})).rejects.toThrow('数据库不可用')

    const down = createHttpDeviceCollection({
      fetcher: async () => jsonResponse({}, 502)
    })
    await expect(down.page({})).rejects.toThrow('HTTP 502')
  })
})
