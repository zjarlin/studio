import { expect, test } from 'bun:test'
import { createOnlineCodeActionGateway } from '../backend/action-executor.ts'

test('在线代码动作网关执行当前发布版本并传递宿主身份与按钮输入', async () => {
  let captured: Request | undefined
  const gateway = createOnlineCodeActionGateway({
    async run(id, request) {
      expect(id).toBe('approve_order')
      captured = request
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ok: true, message: '已审批', refresh: true, data: { id: 7 } }),
      }
    },
  })
  const result = await gateway.execute({
    binding: { kind: 'online-code', target: 'approve_order' },
    payload: { row: { id: 7 } },
    actor: { tenant: 'tenant-a', user: 'operator', role: 'operator' },
  })
  expect(result).toEqual({ ok: true, message: '已审批', refresh: true, data: { id: 7 } })
  expect(captured?.headers.get('x-action-tenant')).toBe('tenant-a')
  expect(captured?.headers.get('x-action-user')).toBe('operator')
  expect(await captured?.json()).toMatchObject({ payload: { row: { id: 7 } }, tenant: 'tenant-a' })
})

test('在线代码动作失败向调用方暴露状态，不伪装为成功', async () => {
  const gateway = createOnlineCodeActionGateway({
    async run() {
      return { status: 422, headers: { 'content-type': 'application/json' }, body: '{"ok":false,"message":"库存不足"}' }
    },
  })
  await expect(gateway.execute({
    binding: { kind: 'online-code', target: 'approve_order' },
    payload: {},
    actor: { tenant: 'tenant-a', user: 'operator' },
  })).rejects.toThrow('库存不足')
})
