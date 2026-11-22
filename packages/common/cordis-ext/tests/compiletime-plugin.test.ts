import { describe, expect, test } from 'bun:test'
import { CompiletimePlugin, resolveCompiletimePluginOrder } from '../frontend/index.ts'

class BasePlugin extends CompiletimePlugin {
  readonly manifest = { id: 'test/base', name: 'Base', description: '测试基类' }

  override apply(): void {}
}

class DependentPlugin extends CompiletimePlugin {
  readonly manifest = { id: 'test/dependent', name: 'Dependent', description: '依赖基类' }

  override readonly dependsOn = [BasePlugin]

  override apply(): void {}
}

// 依赖必须写成实例字段：字段初始化在构造时求值，两个类此时都已定义，环仍能被解析器看到。
class CycleAPlugin extends CompiletimePlugin {
  readonly manifest = { id: 'test/cycle-a', name: 'CycleA', description: '环 A' }

  override readonly dependsOn = [CycleBPlugin]

  override apply(): void {}
}

class CycleBPlugin extends CompiletimePlugin {
  readonly manifest = { id: 'test/cycle-b', name: 'CycleB', description: '环 B' }

  override readonly dependsOn = [CycleAPlugin]

  override apply(): void {}
}

describe('CompiletimePlugin', () => {
  test('惰性端口先绑定，再启动配置，最后安装应用；不依赖发现顺序', () => {
    class Port extends BasePlugin {
      override readonly phase = 'provide' as const
    }
    class Config extends BasePlugin {
      override readonly phase = 'before-app' as const
    }
    const port = new Port()
    const config = new Config()
    const app = new BasePlugin()
    expect(resolveCompiletimePluginOrder([app, config, port])).toEqual([port, config, app])

    class InvalidPort extends Port { override readonly dependsOn = [Config] }
    expect(() => resolveCompiletimePluginOrder([new InvalidPort(), config])).toThrow('后续阶段')
  })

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
      '编译时插件 test/dependent 缺少依赖: BasePlugin',
    )
  })

  test('循环依赖时直接失败', () => {
    expect(() => resolveCompiletimePluginOrder([new CycleAPlugin(), new CycleBPlugin()])).toThrow(
      '编译时插件存在循环依赖: CycleAPlugin -> CycleBPlugin -> CycleAPlugin',
    )
  })
})
