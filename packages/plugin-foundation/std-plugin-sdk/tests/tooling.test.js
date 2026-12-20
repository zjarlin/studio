import { describe, expect, test } from 'bun:test'
import {
  createMcpHandler,
  Resource,
  Tool,
  ToolRegistry,
} from '@zjarlin/plugin-sdk/tooling'

class ItemCapabilities {
  constructor() {
    this.calls = []
  }

  read(input, context) {
    this.calls.push(context.subject)
    return { id: input.id, subject: context.subject }
  }

  remove() {
    throw new Error('示例服务拒绝删除')
  }

  resource(params) {
    return { id: params.id, source: 'resource' }
  }
}

// JS 测试不依赖装饰器语法，直接验证注解创建的元数据以及服务实例注册后的投影。
Tool({
  id: 'demo.item.read',
  title: '读取条目',
  description: '读取一个条目',
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id'],
  },
  group: 'item',
  tags: ['item', 'reader'],
  effect: 'read',
  resources: ['demo://items/{id}'],
})(
  ItemCapabilities.prototype,
  'read',
  Object.getOwnPropertyDescriptor(ItemCapabilities.prototype, 'read'),
)
Tool({
  id: 'demo.item.remove',
  title: '删除条目',
  description: '删除一个条目',
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id'],
  },
  group: 'item',
  tags: ['item', 'writer'],
  effect: 'write',
  destructive: true,
})(
  ItemCapabilities.prototype,
  'remove',
  Object.getOwnPropertyDescriptor(ItemCapabilities.prototype, 'remove'),
)
Resource({
  id: 'demo.resource.item',
  uriTemplate: 'demo://items/{id}',
  title: '条目资源',
  description: '按 id 读取条目',
  group: 'item',
  tags: ['item'],
})(
  ItemCapabilities.prototype,
  'resource',
  Object.getOwnPropertyDescriptor(ItemCapabilities.prototype, 'resource'),
)

const context = { subject: 'caller-a', signal: new AbortController().signal }

function registryWithCapabilities() {
  const registry = new ToolRegistry()
  registry.register(new ItemCapabilities())
  return registry
}

describe('SDK 通用注解工具注册层', () => {
  test('同一注解生成 Pi 工具，并按标签裁剪', async () => {
    const registry = registryWithCapabilities()
    expect(registry.list().map((item) => item.id)).toEqual([
      'demo.item.read',
      'demo.item.remove',
    ])
    expect(
      registry.list({ tags: ['item', 'reader'] }).map((item) => item.id),
    ).toEqual(['demo.item.read'])
    expect(registry.list({ tags: ['writer'], anyTag: true })[0]).toMatchObject({
      name: 'demo_item_remove',
      effect: 'write',
      confirmation: 'explicit',
      destructive: true,
    })
    const [read] = registry.toAgentTools()
    expect(await read.execute({ id: 'a' }, context)).toEqual({
      id: 'a',
      subject: 'caller-a',
    })
    expect(
      registry.call('demo.item.remove', { id: 'a' }, context),
    ).rejects.toThrow('示例服务拒绝删除')
  })

  test('资源模板与工具共享实例和调用上下文', async () => {
    const registry = registryWithCapabilities()
    expect(registry.listResources()[0].uriTemplate).toBe('demo://items/{id}')
    expect(await registry.readResource('demo://items/a%20b', context)).toEqual({
      id: 'a b',
      source: 'resource',
    })
  })

  test('重复注册失败，注销只移除该次注册的实例', () => {
    const registry = new ToolRegistry()
    const first = registry.register(new ItemCapabilities())
    expect(() => registry.register(new ItemCapabilities())).toThrow('重复')
    first()
    expect(registry.list()).toEqual([])
    registry.register(new ItemCapabilities())
    expect(registry.list()).toHaveLength(2)
  })

  test('MCP 适配器消费同一份描述符、筛选与执行上下文', async () => {
    const registry = registryWithCapabilities()
    const handler = createMcpHandler({
      name: 'demo',
      version: '1.0.0',
      registry,
      context: () => context,
    })
    const request = (body) =>
      handler(
        new Request('http://example.test/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
    const listed = await (
      await request({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    ).json()
    expect(listed.result.tools.map((tool) => tool.name)).toEqual([
      'demo_item_read',
      'demo_item_remove',
    ])
    expect(listed.result.tools[1].annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    })
    const called = await (
      await request({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'demo_item_read', arguments: { id: 'a' } },
      })
    ).json()
    expect(called.result.structuredContent).toEqual({
      id: 'a',
      subject: 'caller-a',
    })
    const failed = await (
      await request({
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: { name: 'demo_item_remove', arguments: { id: 'a' } },
      })
    ).json()
    expect(failed.result.structuredContent.error).toMatchObject({
      code: 'TOOL_EXECUTION_FAILED',
      message: '示例服务拒绝删除',
    })
    const resource = await (
      await request({
        jsonrpc: '2.0',
        id: 3,
        method: 'resources/read',
        params: { uri: 'demo://items/42' },
      })
    ).json()
    expect(JSON.parse(resource.result.contents[0].text)).toEqual({
      id: '42',
      source: 'resource',
    })
  })
})
