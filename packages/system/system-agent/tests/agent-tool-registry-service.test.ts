import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '@zjarlin/cordis-ext/backend'
import { AgentToolRegistry } from '../backend/service/agent-tool-registry-service.ts'

test('AgentToolRegistry 经 cordis-ext 桥接发布为 std:agent-tools 服务', async () => {
  const root = new Context()
  const fiber = await root.plugin(apply)
  const service = root.get('std:agent-tools')
  expect(service).toBe(root.di.get(AgentToolRegistry))
  const off = service.register({ name: 'q', description: '', parameters: {}, execute: () => 1 })
  expect(service.list().map((tool: { name: string }) => tool.name)).toEqual(['q'])
  off()
  expect(service.list()).toEqual([])
  await fiber.dispose()
})
