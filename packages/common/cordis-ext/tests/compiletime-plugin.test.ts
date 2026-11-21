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
  test('省略 manifest.id 时由类名派生', () => {
    @Single(CompiletimePlugin)
    class VueCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: 'Vue 应用', description: '派生 id' }

      override apply(): void {}
    }

    expect(new VueCompiletimePlugin().id).toBe('vue')
  })

  test('派生规则去掉插件后缀并转 kebab-case', () => {
    @Single(CompiletimePlugin)
    class LayoutVueHostCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '布局 Vue 适配', description: '派生 id' }

      override apply(): void {}
    }
    @Single(CompiletimePlugin)
    class BrowserAuthPlugin extends CompiletimePlugin {
      readonly manifest = { name: '认证会话', description: '派生 id' }

      override apply(): void {}
    }

    expect(new LayoutVueHostCompiletimePlugin().id).toBe('layout-vue-host')
    expect(new BrowserAuthPlugin().id).toBe('browser-auth')
  })

  test('显式 manifest.id 优先于类名', () => {
    @Single(CompiletimePlugin)
    class HostRequestCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { id: 'host/request', name: '请求客户端', description: '显式 id' }

      override apply(): void {}
    }

    expect(new HostRequestCompiletimePlugin().id).toBe('host/request')
  })

  // 生产构建会把 `constructor.name` 压成 `p`、`e` 这类短名，而传给装饰器的类名字面量会被保留。
  // 把 `name` 改短就等于复现压缩后的可观测状态：派生 id 仍须是原来那个。
  test('类名被压缩后仍派生出原 id', () => {
    @Single(CompiletimePlugin)
    class MangledCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '压缩类名', description: '派生 id' }

      override apply(): void {}
    }
    Object.defineProperty(MangledCompiletimePlugin, 'name', { value: 'p' })

    expect(new MangledCompiletimePlugin().id).toBe('mangled')
  })

  test('没有装饰器的类退回 constructor.name', () => {
    class PlainPlugin extends CompiletimePlugin {
      readonly manifest = { name: '无装饰器', description: '退回运行时类名' }

      override apply(): void {}
    }

    expect(new PlainPlugin().id).toBe('plain')
  })

  test('两个插件派生出同一个 id 时直接失败', () => {
    @Single(CompiletimePlugin)
    class DuplicatedCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '第一个', description: '抢占 id' }

      override apply(): void {}
    }

    expect(() =>
      resolveCompiletimePluginOrder([
        new DuplicatedCompiletimePlugin(),
        new DuplicatedCompiletimePlugin(),
      ]),
    ).toThrow('编译时插件重复注册: duplicated')

    // 不同类、同 id：报错要带类名，否则两个插件看起来一模一样。
    @Single(CompiletimePlugin)
    class AnotherCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { id: 'duplicated', name: '第二个', description: '同 id' }

      override apply(): void {}
    }

    expect(() =>
      resolveCompiletimePluginOrder([new DuplicatedCompiletimePlugin(), new AnotherCompiletimePlugin()]),
    ).toThrow('编译时插件 id 冲突: duplicated，来自 DuplicatedCompiletimePlugin（id 由类名派生） 和 AnotherCompiletimePlugin（id=duplicated）')
  })
})
