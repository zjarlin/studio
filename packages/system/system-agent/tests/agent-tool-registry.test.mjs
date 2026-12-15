import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { AgentToolStore } from '../backend/service/agent-tool-registry.ts'

test('Agent 工具注册表去重、返回可回收 disposer，并给工具执行上下文', async () => {
  const store = new AgentToolStore()
  const off = store.register({
    name: 'query_devices',
    description: '按租户查询设备',
    parameters: { type: 'object', properties: {} },
    execute: (_args, context) => ({ tenant: context.tenantId }),
  })
  assert.throws(() => store.register({ name: 'query_devices', description: '', parameters: {}, execute() {} }), /重复/)
  assert.equal(store.list().length, 1)
  assert.equal(store.list()[0].execute({}, { userId: 1, tenantId: 't', roles: [] }).tenant, 't')
  off()
  assert.equal(store.list().length, 0)

  // Cordis 侧同一个名称：插件 inject 后拿到的就是它，关闭插件后清理。
  const root = new Context()
  await root.plugin({ name: 'host', apply(ctx) { ctx.provide('std:agent-tools', store) } })
  const fiber = await root.plugin({
    name: 'domain',
    inject: ['std:agent-tools'],
    apply(ctx) {
      ctx.effect(() => ctx.get('std:agent-tools').register({ name: 'q', description: '', parameters: {}, execute: () => 1 }))
    },
  })
  assert.equal(store.list().length, 1)
  await fiber.dispose()
  assert.equal(store.list().length, 0)
  await root.fiber.dispose()
})
