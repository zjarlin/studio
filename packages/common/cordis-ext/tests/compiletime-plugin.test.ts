import { describe, expect, test } from 'bun:test'
import { CompiletimePlugin, resolveCompiletimePluginOrder } from '../frontend/index.ts'

class BasePlugin extends CompiletimePlugin {
  override apply(): void {}
}

class DependentPlugin extends CompiletimePlugin {
  override readonly dependsOn = [BasePlugin]

  override apply(): void {}
}

class CycleAPlugin extends CompiletimePlugin {
  override get dependsOn() {
    return [CycleBPlugin]
  }

  override apply(): void {}
}

class CycleBPlugin extends CompiletimePlugin {
  override get dependsOn() {
    return [CycleAPlugin]
  }

  override apply(): void {}
}

describe('CompiletimePlugin', () => {
  test('按 dependsOn 拓扑排序', () => {
    const ordered = resolveCompiletimePluginOrder([
      new DependentPlugin(),
      new BasePlugin(),
    ])

    expect(ordered.map((plugin) => plugin.constructor.name)).toEqual([
      'BasePlugin',
      'DependentPlugin',
    ])
  })

  test('缺少依赖时直接失败', () => {
    expect(() => resolveCompiletimePluginOrder([new DependentPlugin()])).toThrow(
      '编译时插件 DependentPlugin 缺少依赖: BasePlugin',
    )
  })

  test('循环依赖时直接失败', () => {
    expect(() => resolveCompiletimePluginOrder([new CycleAPlugin(), new CycleBPlugin()])).toThrow(
      '编译时插件存在循环依赖: CycleAPlugin -> CycleBPlugin -> CycleAPlugin',
    )
  })
})
