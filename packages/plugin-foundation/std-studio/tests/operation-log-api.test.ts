import { expect, test } from 'bun:test'
import { loadOperationLogPage, loadOperationLogSources } from '../frontend/plugins/operation-log/api.ts'

test('操作日志页按 tab 查询并把筛选条件交给壳接口', async () => {
  const original = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    requests.push(url)
    if (url === '/api/operation-logs/sources') {
      return Response.json({ list: [{ id: 'std-plugin-scada', title: 'SCADA 操作', order: 100 }] })
    }
    return Response.json({ list: [{ id: '1', source: 'std-plugin-scada', action: '保存设备', result: 0 }], total: 1 })
  }) as typeof fetch
  try {
    expect(await loadOperationLogSources()).toEqual([{ id: 'std-plugin-scada', title: 'SCADA 操作', order: 100 }])
    const page = await loadOperationLogPage('std-plugin-scada', {
      pageNo: 2, pageSize: 50, username: ' operator ', action: ' 保存 ',
    })
    expect(page.total).toBe(1)
    expect(requests[1]).toBe('/api/operation-logs/std-plugin-scada/page?pageNo=2&pageSize=50&username__like=operator&action__like=%E4%BF%9D%E5%AD%98')
  } finally {
    globalThis.fetch = original
  }
})
