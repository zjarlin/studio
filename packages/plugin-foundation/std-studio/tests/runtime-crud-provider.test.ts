import { expect, test } from 'bun:test'
import { createSystemRuntimeCrud } from '../backend/system/runtime-crud.ts'

const context = { principal: { tenantId: 'default', permissions: ['*:*:*'], roles: ['super_admin'] } }

test('标准宿主把 system_role 运行期页面映射到 domain Roles 服务', async () => {
  let query = ''
  let written = ''
  const runtime = createSystemRuntimeCrud({
    roles: {
      async page(params) {
        query = params.toString()
        return Response.json({ list: [{ id: 2, code: 'operator', name: '操作员' }], total: 1 })
      },
      async write(request) {
        written = await request.text()
        return Response.json(true)
      },
    },
    tenants: { async page() { return Response.json({ list: [], total: 0 }) }, async write() { return Response.json(true) } },
    audit: { async page() { return Response.json({ list: [], total: 0 }) } },
    organization: { async page() { return Response.json({ list: [], total: 0 }) }, async write() { return Response.json(true) } },
  })
  expect(runtime.has('system_role')).toBe(true)
  expect(runtime.has('system_operate_log')).toBe(true)
  expect(runtime.has('unknown')).toBe(false)
  expect(await runtime.page('system_role', context, { pageNo: '1', pageSize: '20' })).toEqual({
    list: [{ id: 2, code: 'operator', name: '操作员' }], total: 1,
  })
  expect(query).toBe('pageNo=1&pageSize=20')
  expect(await runtime.update('system_role', context, { id: 2, name: '操作员改' })).toBe(true)
  expect(JSON.parse(written)).toEqual({ id: 2, name: '操作员改' })
})

test('运行期适配器不放行非管理主体，也不伪造宿主不存在的资源', async () => {
  const runtime = createSystemRuntimeCrud({
    roles: { async page() { return Response.json({ list: [], total: 0 }) }, async write() { return Response.json(true) } },
    tenants: { async page() { return Response.json({ list: [], total: 0 }) }, async write() { return Response.json(true) } },
    audit: { async page() { return Response.json({ list: [], total: 0 }) } },
    organization: { async page() { return Response.json({ list: [], total: 0 }) }, async write() { return Response.json(true) } },
  })
  await expect(runtime.page('system_role', { principal: { tenantId: 'default' } }, {})).rejects.toMatchObject({ status: 403 })
  await expect(runtime.page('unknown', context, {})).rejects.toMatchObject({ status: 404 })
})
