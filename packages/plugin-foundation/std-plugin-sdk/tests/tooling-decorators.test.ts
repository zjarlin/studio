import { expect, test } from 'bun:test'
import { Resource, Tool, ToolRegistry } from '@zjarlin/plugin-sdk/tooling'

class DecoratedCapabilities {
  @Tool({
    id: 'demo.decorated.read',
    title: '装饰器读取',
    description: '使用真实 TypeScript 装饰器声明',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    group: 'demo',
    tags: ['read'],
    effect: 'read',
  })
  read(input: unknown) {
    return { id: (input as { id: string }).id }
  }
}

test('SDK 注解可由 TypeScript 装饰器语法直接使用', async () => {
  const registry = new ToolRegistry()
  registry.register(new DecoratedCapabilities())
  expect(await registry.call('demo.decorated.read', { id: 'a' }, {})).toEqual({ id: 'a' })
})

class DecoratedResources {
  @Resource({
    id: 'demo.decorated.resource',
    uriTemplate: 'demo://items/{id}',
    title: '装饰器资源',
    description: '使用真实 TypeScript 装饰器声明资源',
    group: 'demo',
  })
  read(params: Record<string, string>) {
    return { id: params.id }
  }
}

test('SDK 资源注解可由标准装饰器语法直接使用', async () => {
  const registry = new ToolRegistry()
  registry.register(new DecoratedResources())
  expect(await registry.readResource('demo://items/a', {})).toEqual({ id: 'a' })
})

class BaseCapabilities {
  @Tool({
    id: 'demo.inherited.read', title: '基类读取', description: '基类实现',
    inputSchema: { type: 'object' }, group: 'demo',
  })
  read(): string {
    return 'base'
  }
}

class DerivedCapabilities extends BaseCapabilities {
  @Tool({
    id: 'demo.inherited.read', title: '派生类读取', description: '派生类实现',
    inputSchema: { type: 'object' }, group: 'demo',
  })
  override read(): string {
    return 'derived'
  }
}

test('覆盖继承方法时只注册当前实现，不重复登记基类能力', async () => {
  const registry = new ToolRegistry()
  registry.register(new DerivedCapabilities())
  expect(registry.list()).toHaveLength(1)
  expect(await registry.call('demo.inherited.read', {}, {})).toBe('derived')
})
