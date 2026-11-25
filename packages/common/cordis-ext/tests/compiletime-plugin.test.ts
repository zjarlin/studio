import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { Single } from '../backend/index.ts'
import {
  CompiletimePlugin,
  DEFAULT_COMPILETIME_PLUGIN_CATEGORY,
  DEFAULT_COMPILETIME_PLUGIN_PUBLISHER,
  resolveCompiletimePluginOrder,
} from '../frontend/index.ts'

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
  test('配置泛型与 Cordis 桥接保留实例 this', async () => {
    const root = new Context()
    const seen: string[] = []

    class ConfiguredPlugin extends CompiletimePlugin<Context, { readonly value: string }> {
      readonly manifest = { id: 'test/configured', name: 'Configured', description: '配置插件' }

      override apply(_ctx: Context, config: { readonly value: string }): void {
        seen.push(`${this.id}:${config.value}`)
      }
    }

    const fiber = root.plugin(new ConfiguredPlugin().toCordisPlugin(), { value: 'ok' })
    await fiber

    expect(fiber.state).toBe(2)
    expect(seen).toEqual(['test/configured:ok'])
  })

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

  // 省略 category / publisher 的清单不该让市场卡片变成空字段：默认值只在基类补一次，
  // 各插件不必抄 `category: 'platform'` + `publisher: '内置平台'` 两行。
  test('resolvedManifest 补齐 category 与 publisher 的默认值', () => {
    class DefaultedCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = { name: '默认分类', description: '两个字段都省略' }

      override apply(): void {}
    }
    const resolved = new DefaultedCompiletimePlugin().resolvedManifest

    expect(resolved.category).toBe(DEFAULT_COMPILETIME_PLUGIN_CATEGORY)
    expect(resolved.publisher).toBe(DEFAULT_COMPILETIME_PLUGIN_PUBLISHER)
  })

  test('显式写的 category 与 publisher 不被默认值覆盖', () => {
    class ExplicitMetaCompiletimePlugin extends CompiletimePlugin {
      readonly manifest = {
        name: '显式分类',
        description: '两个字段都写',
        category: 'business',
        publisher: '业务包',
      }

      override apply(): void {}
    }
    const resolved = new ExplicitMetaCompiletimePlugin().resolvedManifest

    expect(resolved.category).toBe('business')
    expect(resolved.publisher).toBe('业务包')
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

describe('装配阶段', () => {
  test('final 排在所有 after-app 之后，且不需要枚举它们', () => {
    // 这正是宿主不再维护「业务插件依赖哪些内核插件」清单的依据：
    // 以前要写 `dependsOn: [A, B, C, ...]`，搬走一个插件就漏一个；
    // 现在「在所有 after-app 之后」由阶段表达。
    class LateA extends CompiletimePlugin {
      readonly manifest = { id: 'test/late-a', name: 'LateA', description: '普通 after-app' }

      override apply(): void {}
    }
    class LateB extends CompiletimePlugin {
      readonly manifest = { id: 'test/late-b', name: 'LateB', description: '另一个 after-app' }

      override apply(): void {}
    }
    class Tail extends CompiletimePlugin {
      readonly manifest = { id: 'test/tail', name: 'Tail', description: '收尾' }

      override readonly phase = 'final' as const

      override apply(): void {}
    }

    const ordered = resolveCompiletimePluginOrder([new Tail(), new LateA(), new LateB()])
    expect(ordered.map((plugin) => plugin.id)).toEqual(['test/late-a', 'test/late-b', 'test/tail'])
  })

  test('final 可以依赖 after-app，after-app 不能依赖 final', () => {
    class App extends CompiletimePlugin {
      readonly manifest = { id: 'test/app', name: 'App', description: '应用内装配' }

      override apply(): void {}
    }
    class Tail extends CompiletimePlugin {
      readonly manifest = { id: 'test/tail', name: 'Tail', description: '收尾' }

      override readonly phase = 'final' as const
      override readonly dependsOn = [App]

      override apply(): void {}
    }
    expect(resolveCompiletimePluginOrder([new App(), new Tail()])).toHaveLength(2)

    class BadApp extends CompiletimePlugin {
      readonly manifest = { id: 'test/bad-app', name: 'BadApp', description: '反向依赖' }

      override readonly dependsOn = [Tail]

      override apply(): void {}
    }
    // 两个阶段都要在清单里：缺了 Tail 会先命中「缺少依赖」，测不到阶段顺序这条。
    expect(() => resolveCompiletimePluginOrder([new App(), new BadApp(), new Tail()])).toThrow(
      '后续阶段',
    )
  })

  test('两个 final 插件之间仍按 dependsOn 排序', () => {
    class Mount extends CompiletimePlugin {
      readonly manifest = { id: 'test/mount', name: 'Mount', description: '挂载' }

      override readonly phase = 'final' as const

      override apply(): void {}
    }
    class LoadFeatures extends CompiletimePlugin {
      readonly manifest = { id: 'test/load', name: 'LoadFeatures', description: '装载业务插件' }

      override readonly phase = 'final' as const
      override readonly dependsOn = [Mount]

      override apply(): void {}
    }
    expect(
      resolveCompiletimePluginOrder([new LoadFeatures(), new Mount()]).map((plugin) => plugin.id),
    ).toEqual(['test/mount', 'test/load'])
  })
})

describe('final 阶段的执行语义', () => {
  /**
   * 这条钉住的是「`apply()` 顺序 await、同步返回即完成」这个前提。
   *
   * 它决定了搬到能力包里的插件必须怎么写：需要 `vue-app` 这类**后续**才提供的服务时，
   * 只能建 `inject` 子 fiber，不能 `root.get()` 同步读。
   * 反过来，`final` 里同步读「由 after-app 建子 fiber 提供」的服务会读到 `undefined` ——
   * 那种失败没有任何报错，症状是「业务插件一个都没装上」。
   */
  test('final 里同步读尚未就绪的服务得到 undefined；子 fiber 则等到就绪', async () => {
    const seen: string[] = []
    const root = new Context()

    class AppPhase extends CompiletimePlugin {
      readonly manifest = { id: 'test/app-phase', name: 'AppPhase', description: '' }

      override apply(ctx: Context): void {
        // 不 await：子 fiber 挂在 `test:late-service` 上，服务没提供前不会启动。
        ctx.plugin({
          name: 'test/app-phase/child',
          inject: ['test:late-service'],
          apply() {
            seen.push('child')
          }
        })
      }
    }

    class TailPhase extends CompiletimePlugin {
      readonly manifest = { id: 'test/tail-phase', name: 'Tail', description: '' }

      override readonly phase = 'final' as const

      override apply(ctx: Context): void {
        seen.push(`sync-read:${ctx.get('test:late-service', false) === undefined ? 'undefined' : 'ready'}`)
        ctx.plugin({
          name: 'test/tail/inject',
          inject: ['test:late-service'],
          apply() {
            seen.push('injected')
          }
        })
      }
    }

    await new AppPhase().apply(root)
    await new TailPhase().apply(root)
    // 服务从未提供：同步读必为 undefined，`inject` 子 fiber 也不会启动。
    expect(seen).toEqual(['sync-read:undefined'])
  })
})
