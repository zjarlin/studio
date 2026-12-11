import { expect, test } from 'bun:test'
import { createRequestClient } from '@zjarlin/http/session-client'
import { HttpApiAccessLogService, HttpApiErrorLogService } from '../shared/api.ts'

const start = '2026-12-01 00:00:00'
const end = '2026-12-01 23:59:59'

for (const [resource, field] of [
  ['api-access-log', 'beginTime'],
  ['api-error-log', 'exceptionTime']
] as const) {
  test(`${resource} 列表与导出按契约发送日期范围，清空后移除两端`, async () => {
    const requests: URL[] = []
    const request = createRequestClient({
      mode: 'api',
      apiBase: 'http://example.test/admin-api',
      session: () => ({}),
      fetcher: async (url) => {
        requests.push(new URL(url))
        return url.includes('/export-excel')
          ? new Response(new Uint8Array())
          : Response.json({ code: 0, data: { list: [], total: '0' } })
      }
    })
    const access = new HttpApiAccessLogService(request)
    const error = new HttpApiErrorLogService(request)
    for (const [filter, hasRange] of [
      [{ [field]: [start, end] }, true],
      [{ [field]: start, [field + 'End']: end }, true],
      [{ [field]: [start], [field + 'End']: end }, true],
      [{ [field]: [start, start], [field + 'End']: end }, true],
      [{ [field]: [] }, false],
      [{ [field]: null }, false]
    ] as const) {
      const params = { pageNo: 2, pageSize: 8, applicationName: 'logger', ...filter }
      const original = structuredClone(params)
      if (resource === 'api-access-log') {
        await access.getApiAccessLogPage(params)
        await access.exportApiAccessLog(params)
      } else {
        await error.getApiErrorLogPage(params)
        await error.exportApiErrorLog(params)
      }
      expect(params).toEqual(original)
      expect(requests.map((url) => url.pathname)).toEqual([
        `/admin-api/infra/${resource}/page`,
        `/admin-api/infra/${resource}/export-excel`
      ])
      for (const url of requests) {
        expect(url.searchParams.getAll(field)).toEqual(hasRange ? [start] : [])
        expect(url.searchParams.getAll(field + 'End')).toEqual(hasRange ? [end] : [])
        expect(url.searchParams.get('applicationName')).toBe('logger')
        expect(url.searchParams.get('pageNo')).toBe('2')
        expect(url.searchParams.get('pageSize')).toBe('8')
      }
      requests.length = 0
    }
  })
}
