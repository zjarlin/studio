import { describe, expect, test } from 'bun:test'
import { pluginRegistryChangeOf, pluginRegistryIdOf } from '../backend/model/plugin-registry-model.ts'

describe('插件注册表请求形状', () => {
  test('保留 EntryChange 的 options/legacy 判据', () => {
    expect(pluginRegistryChangeOf({
      id: 'demo/plugin',
      legacy: { name: 'old', config: { a: 1 } },
      options: { name: 'new', enabled: true, sort: 2 },
    })).toEqual({
      id: 'demo/plugin',
      legacy: { name: 'old', config: { a: 1 } },
      options: { name: 'new', enabled: true, sort: 2 },
    })
  })

  test('省略 options 表示删除，非法形状响亮失败', () => {
    expect(pluginRegistryChangeOf({ id: 'demo/plugin' })).toEqual({ id: 'demo/plugin' })
    expect(() => pluginRegistryChangeOf({ id: '' })).toThrow('id')
    expect(() => pluginRegistryChangeOf({ id: 'demo/plugin', options: { name: '' } })).toThrow('options.name')
    expect(() => pluginRegistryChangeOf({ id: 'demo/plugin', options: { name: 'demo', enabled: 'false' } })).toThrow('enabled')
  })

  test('删除端点只接受非空 id', () => {
    expect(pluginRegistryIdOf({ id: 'demo/plugin' })).toBe('demo/plugin')
    expect(() => pluginRegistryIdOf({ id: '' })).toThrow('id')
  })
})
