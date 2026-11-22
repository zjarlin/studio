import { describe, expect, test } from 'bun:test'
import { Single } from '../backend/index.ts'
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
    class Port extends CompiletimePlugin {
      readonly manifest = { id: 'test/port', name: 'Port', description: '惰性端口' }

      override readonly phase = 'provide' as const

      override apply(): void {}
    }
    class Config extends CompiletimePlugin {
      readonly manifest = { id: 'test/config', name: 'Config', description: '配置' }

      override readonly phase = 'before-app' as const

      override apply(): void {}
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

describe('CompiletimePlugin.id', () => {
  test('省略 manifest.id 时等于 manifest.name', () => {
    @Single(CompiletimePlugin)
    class VueCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: 'Vue 应用', description: '省略 id' }

      override apply(): void {}
    }

    expect(new VueCompiletimePlugin().id).toBe('Vue 应用')
  })

  test('显式 manifest.id 覆盖 name', () => {
    @Single(CompiletimePlugin)
    class HostRequestCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { id: 'host/request', name: '请求客户端', description: '显式 id' }

      override apply(): void {}
    }

    expect(new HostRequestCompiletimePlugin().id).toBe('host/request')
  })

  // 这条是防回归的核心：类名、`constructor.name`、`Function#toString` 在生产构建里都被压成
  // `vo`、`SH` 这类短名（实测 `IDS ["vo","yo"]`）。把它们改短就等于复现压缩后的可观测状态，
  // 默认 id 仍必须来自字符串字面量，不能跟着类名漂移。
  test('类名被压缩后默认 id 不变', () => {
    @Single(CompiletimePlugin)
    class MangledCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '压缩类名', description: '省略 id' }

      override apply(): void {}
    }
    const original = MangledCompiletimePlugin.name
    Object.defineProperty(MangledCompiletimePlugin, 'name', { value: 'vo' })
    try {
      expect(new MangledCompiletimePlugin().id).toBe('压缩类名')
    } finally {
      Object.defineProperty(MangledCompiletimePlugin, 'name', { value: original })
    }
  })

  test('没有装饰器的类同样用 manifest.name', () => {
    class PlainPlugin extends CompiletimePlugin {
      readonly manifest = { name: '无装饰器', description: '省略 id' }

      override apply(): void {}
    }

    expect(new PlainPlugin().id).toBe('无装饰器')
  })

  test('resolvedManifest 带回已解析的 id，市场投影不再自己拼', () => {
    @Single(CompiletimePlugin)
    class ManifestCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '清单投影', description: '省略 id' }

      override apply(): void {}
    }
    @Single(CompiletimePlugin)
    class ExplicitCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { id: 'explicit/id', name: '显式清单', description: '显式 id' }

      override apply(): void {}
    }

    const derived = new ManifestCompiletimePlugin().resolvedManifest
    expect(derived.id).toBe('清单投影')
    expect(derived.name).toBe('清单投影')
    expect(derived.description).toBe('省略 id')
    expect(new ExplicitCompiletimePlugin().resolvedManifest.id).toBe('explicit/id')
  })

  test('两个插件同 id（默认即重名）时直接失败，并指出该改哪边', () => {
    @Single(CompiletimePlugin)
    class DuplicatedCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '重名插件', description: '第一个' }

      override apply(): void {}
    }
    @Single(CompiletimePlugin)
    class AnotherCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '重名插件', description: '第二个' }

      override apply(): void {}
    }

    expect(() =>
      resolveCompiletimePluginOrder([
        new DuplicatedCompiletimePlugin(),
        new AnotherCompiletimePlugin(),
      ]),
    ).toThrow(
      '编译时插件 id 冲突: 重名插件，来自 name=重名插件 和 name=重名插件。' +
        '默认 id 就是 manifest.name，重名的插件请显式写 manifest.id。',
    )
  })

  test('显式 id 撞上别人的默认 name 也会失败，并报出显式 id', () => {
    @Single(CompiletimePlugin)
    class DefaultNameCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: 'shared', description: '省略 id' }

      override apply(): void {}
    }
    @Single(CompiletimePlugin)
    class ExplicitClaimCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { id: 'shared', name: '显式抢注', description: '显式 id' }

      override apply(): void {}
    }

    expect(() =>
      resolveCompiletimePluginOrder([
        new DefaultNameCompiletimePlugin(),
        new ExplicitClaimCompiletimePlugin(),
      ]),
    ).toThrow('来自 name=shared 和 name=显式抢注（id=shared）')
  })
})
