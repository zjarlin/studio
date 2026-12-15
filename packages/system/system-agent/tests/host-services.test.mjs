import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { registerPageAgent } from '../../../plugin-foundation/std-plugin-sdk/frontend.js'
import { registerAgentTool } from '../../../plugin-foundation/std-plugin-sdk/backend.js'
import { createPageAgentRegistry, createPageAgentService } from '../frontend/components/page-agent/registry.ts'
import { AgentToolStore } from '../backend/service/agent-tool-registry.ts'

test('SDK 注册页面助手/服务端工具与宿主 std:page-agent / std:agent-tools 服务接通', async () => {
  const layout = new Map()
  const pageAgent = createPageAgentRegistry()
  const tools = new AgentToolStore()
  const root = new Context()
  await root.plugin({
    name: 'host-services',
    apply(ctx) {
      ctx.provide('std:layout', {
        register(kind, item) {
          if (kind !== 'page') return () => {}
          layout.set(item.id, item)
          return () => layout.delete(item.id)
        },
      })
      ctx.provide('std:page-agent', createPageAgentService(pageAgent))
      ctx.provide('std:agent-tools', tools)
    },
  })
  let page
  const fiber = await root.plugin({
    name: 'binary-plugin',
    inject: ['std:layout', 'std:page-agent', 'std:agent-tools'],
    apply(ctx) {
      ctx.effect(() => ctx.get('std:layout').register('page', {
        id: 'notice', title: '公告管理', mount: () => () => {},
      }))
      registerPageAgent(ctx, {
        id: () => 'notice',
        prompt: () => '公告管理提示词',
        getContext: () => ({ page: 'notice' }),
        tools: [{ name: 'read_notice', description: '读取', parameters: {}, execute: () => ({ ok: true }) }],
      })
      registerAgentTool(ctx, {
        name: 'query_notices',
        description: '查询公告',
        parameters: {},
        execute: (_args, context) => context.tenantId,
      })
      page = ctx.get('std:layout')
    },
  })
  assert.ok(page)
  assert.equal(layout.get('notice').title, '公告管理')
  assert.equal(pageAgent.registry.current().prompt(), '公告管理提示词')
  assert.equal(tools.list().length, 1)
  assert.equal(tools.list()[0].name, 'query_notices')
  await fiber.dispose()
  assert.equal(layout.size, 0)
  assert.equal(pageAgent.registry.current(), undefined)
  assert.equal(tools.list().length, 0)
  await root.fiber.dispose()
})
