import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import type { Token } from '../backend/tokens.ts'
import {
  CompiletimePlugin,
  InversifyBackend,
  type CompiletimePluginManifest,
  type CompiletimePluginPhase,
} from '../backend/index.ts'
import {
  InversifyUi,
  applyCompiletimePlugins as applyFromFrontend,
  createCompiletimeContext as createFromFrontend,
} from '../frontend/index.ts'
import {
  applyCompiletimePlugins as applyFromBackend,
  createCompiletimeContext as createFromBackend,
} from '../backend/bootstrap.ts'

/**
 * 前后端**同构的启动那一段**。
 *
 * 这组用例挡的是「两端各写一份顺序逻辑」：以前 `ui/src/quickstart/application.ts`
 * 与 `backend-ts/src/app/host/application.ts` 各有一段 `for (plugin of order(...))`，
 * 漂移的症状（一端调了 `shouldApply()`、另一端没调）在运行时没有报错，
 * 只表现为「声明了条件却照样装」。
 *
 * ## 为什么用例显式传清单
 *
 * `@Single(CompiletimePlugin)` 的登记表是**进程级**的，`bun test` 又把所有文件放在
 * 同一个进程里跑。`compiletime-plugin.test.ts` 有一组**故意重名**的夹具（它要证明
 * id 冲突会报错），执行过后那两个类就永久留在登记表里 —— 启动面若走默认的
 * `getAll()`，排序会撞上它们并抛出与被测行为无关的 id 冲突。
 *
 * 所以用例一律把探针清单**显式**传进去（函数的第二个参数就是为此存在），
 * 「省略清单时读容器」这条由后端宿主的 `tests/app/host-plugins.test.ts` 端到端证明：
 * 那里八个宿主插件必须按阶段装齐，走漏了就直接红。
 */

const applied: string[] = []

/** 探针基类：只承载「记一次 apply」这一个行为，子类只声明阶段与依赖。 */
abstract class Probe extends CompiletimePlugin {
  abstract override readonly manifest: CompiletimePluginManifest

  override apply(_root: Context): void {
    applied.push(this.id)
  }
}

describe('前后端同构的启动面', () => {
  test('两个入口导出的是**同一个函数对象**，不是各写一份', () => {
    // 这条是整组用例的地基：只要有人给前端另写一份「差不多的」循环，
    // 下面关于顺序与 `shouldApply()` 的断言就只覆盖了一半。
    expect(applyFromFrontend).toBe(applyFromBackend)
    expect(createFromFrontend).toBe(createFromBackend)
  })

  test('createCompiletimeContext 建根、装桥，并把 baseUrl 交给根上下文', async () => {
    const root = await createFromBackend(InversifyBackend, {
      baseUrl: 'file:///app/main.ts',
    })
    try {
      expect(root.di).toBeTruthy()
      expect(root.baseUrl).toBe('file:///app/main.ts')
      // 桥接发布在 `di` 这个服务名上：后面所有插件都从 `root.di` 取容器。
      expect(root.get('di')).toBeDefined()
    } finally {
      await root.fiber.dispose()
    }
  })

  test('不传 baseUrl 时保持 Cordis 默认值（浏览器没有相对模块说明符）', async () => {
    const root = await createFromFrontend(InversifyUi)
    try {
      expect(root.baseUrl).toBeUndefined()
      expect(root.di).toBeTruthy()
    } finally {
      await root.fiber.dispose()
    }
  })

  test('没装 DI 桥时给出可诊断的错误，而不是先崩在默认参数上', async () => {
    const root = new Context()
    try {
      await expect(applyFromBackend(root, [])).rejects.toThrow(
        'applyCompiletimePlugins() 需要先安装 DI 桥',
      )
    } finally {
      await root.fiber.dispose()
    }
  })

  test('按 phase 顺序执行，与登记顺序无关', async () => {
    class Final extends Probe {
      readonly manifest = { id: 'test/final', name: 'final', description: 'final 阶段探针' }
      override readonly phase: CompiletimePluginPhase = 'final'
    }
    class Provide extends Probe {
      readonly manifest = { id: 'test/provide', name: 'provide', description: 'provide 阶段探针' }
      override readonly phase: CompiletimePluginPhase = 'provide'
    }
    class BeforeApp extends Probe {
      readonly manifest = {
        id: 'test/before-app',
        name: 'before-app',
        description: 'before-app 阶段探针',
      }
      override readonly phase: CompiletimePluginPhase = 'before-app'
    }

    const root = await createFromFrontend(InversifyUi)
    try {
      applied.length = 0
      const plugins = await applyFromFrontend(root, [
        new Final(),
        new BeforeApp(),
        new Provide(),
      ])
      expect(plugins.map((plugin) => plugin.id)).toEqual([
        'test/provide',
        'test/before-app',
        'test/final',
      ])
      expect(applied).toEqual(['test/provide', 'test/before-app', 'test/final'])
    } finally {
      await root.fiber.dispose()
    }
  })

  test('同阶段内 dependsOn 先于依赖方执行', async () => {
    class Dependency extends Probe {
      readonly manifest = { id: 'test/dependency', name: 'dependency', description: '被依赖的探针' }
    }
    class Dependent extends Probe {
      readonly manifest = { id: 'test/dependent', name: 'dependent', description: '依赖前者的探针' }
      override readonly dependsOn = [Dependency]
    }

    const root = await createFromBackend(InversifyBackend)
    try {
      applied.length = 0
      await applyFromBackend(root, [new Dependent(), new Dependency()])
      expect(applied).toEqual(['test/dependency', 'test/dependent'])
    } finally {
      await root.fiber.dispose()
    }
  })

  test('每个节点是真正的 Cordis 子 fiber：注册表可见、绑定随节点卸载、互不越权', async () => {
    const order: string[] = []
    const firstPort: Token<string> = Symbol('test/first-port')
    const secondPort: Token<string> = Symbol('test/second-port')
    let secondTx: Token<string> | undefined

    class First extends CompiletimePlugin {
      readonly manifest = { id: 'test/node-first', name: 'first', description: '先装的节点' }
      override readonly phase: CompiletimePluginPhase = 'provide'

      override apply(root: Context): void {
        order.push('apply:first')
        root.di.bindInstance(firstPort, 'first')
        root.effect(() => () => { order.push('dispose:first') })
      }
    }
    class Second extends CompiletimePlugin {
      readonly manifest = { id: 'test/node-second', name: 'second', description: '依赖前者的节点' }
      override readonly phase: CompiletimePluginPhase = 'provide'
      override readonly dependsOn = [First]

      override apply(root: Context): void {
        // 前者在自己的 fiber 里绑定的端口仍然可读：先卸载的永远是依赖方。
        order.push(`apply:second:${root.di.get(firstPort)}`)
        secondTx = Symbol('test/second-port')
        root.di.bindInstance(secondTx, 'second')
        root.effect(() => () => { order.push('dispose:second') })
      }
    }

    const root = await createFromBackend(InversifyBackend)
    const children: { name: string; state: number; dispose: () => Promise<void> }[] = []
    const off = root.on('internal/plugin', (fiber: { name: string; state: number; dispose: () => Promise<void> }) => {
      if (fiber.name.startsWith('test/node-')) children.push(fiber)
    })
    try {
      const plugins = await applyFromBackend(root, [new Second(), new First()])
      expect(plugins.map((plugin) => plugin.id)).toEqual(['test/node-first', 'test/node-second'])
      off()

      // 每个节点在 Cordis 注册表里各有一条活 fiber，不是「同一根上下文里排队调函数」。
      // 2 = ACTIVE；事件顺序即拓扑顺序。
      expect(children.map((fiber) => [fiber.name, fiber.state])).toEqual([
        ['test/node-first', 2],
        ['test/node-second', 2],
      ])
      expect(root.registry.size).toBeGreaterThanOrEqual(2)

      await children[0]!.dispose()
      expect(order).toEqual(['apply:first', 'apply:second:first', 'dispose:first'])
      // 关键判据：节点自己的绑定随它一起消失，而兄弟节点的仍在。
      // 这正是「所有节点共用根 fiber」做不到的部分 —— 那时第一次卸载会摘掉全部端口。
      expect(root.di.get(firstPort, { optional: true })).toBeUndefined()
      expect(root.di.get(secondTx!)).toBe('second')
      expect(children[0]!.state).toBe(4)

      await children[1]!.dispose()
      expect(order).toEqual(['apply:first', 'apply:second:first', 'dispose:first', 'dispose:second'])
      expect(root.di.get(secondTx!, { optional: true })).toBeUndefined()
    } finally {
      off()
      await root.fiber.dispose()
    }
  })

  test('根卸载按创建顺序逆序回收：依赖方先于被依赖方', async () => {
    const order: string[] = []

    class Base extends CompiletimePlugin {
      readonly manifest = { id: 'test/dispose-base', name: 'base', description: '被依赖的节点' }
      override readonly phase: CompiletimePluginPhase = 'provide'

      override apply(root: Context): void {
        root.effect(() => () => { order.push('dispose:base') })
      }
    }
    class Dependent extends CompiletimePlugin {
      readonly manifest = { id: 'test/dispose-dependent', name: 'dependent', description: '依赖方' }
      override readonly phase: CompiletimePluginPhase = 'provide'
      override readonly dependsOn = [Base]

      override apply(root: Context): void {
        root.effect(() => () => { order.push('dispose:dependent') })
      }
    }

    const root = await createFromBackend(InversifyBackend)
    await applyFromBackend(root, [new Dependent(), new Base()])
    await root.fiber.dispose()
    // 只断言相对顺序：两条清理可以并发，但「依赖方先卸」不能反过来。
    expect(order.indexOf('dispose:dependent')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('dispose:dependent')).toBeLessThan(order.indexOf('dispose:base'))
  })

  test('shouldApply() 为假的插件不 apply，也不出现在返回清单里', async () => {
    class Skipped extends Probe {
      readonly manifest = { id: 'test/skipped', name: 'skipped', description: '自判不激活的探针' }
      override readonly phase: CompiletimePluginPhase = 'after-app'

      // 这是「登录后才知道」的那一类条件：排序期看不出来，只能由组合根在
      // `apply()` 前再问一次。跳过这一步的症状是「声明了条件却照样装」，不报错。
      override shouldApply(): boolean {
        return false
      }
    }
    class Applied extends Probe {
      readonly manifest = { id: 'test/applied', name: 'applied', description: '正常激活的探针' }
      override readonly phase: CompiletimePluginPhase = 'after-app'
    }

    const root = await createFromBackend(InversifyBackend)
    try {
      applied.length = 0
      const plugins = await applyFromBackend(root, [new Skipped(), new Applied()])
      expect(plugins.map((plugin) => plugin.id)).toEqual(['test/applied'])
      expect(applied).toEqual(['test/applied'])
    } finally {
      await root.fiber.dispose()
    }
  })

  test('apply 抛错时不自行卸载：已装的插件与容器都还在，回收由调用方决定', async () => {
    class Installed extends Probe {
      readonly manifest = { id: 'test/installed', name: 'installed', description: '先装上的探针' }
      override readonly phase: CompiletimePluginPhase = 'provide'
    }
    class Boom extends Probe {
      readonly manifest = { id: 'test/boom', name: 'boom', description: '装载中途失败的探针' }
      override readonly phase: CompiletimePluginPhase = 'provide'

      override apply(): never {
        throw new Error('apply 失败也要把 root 留给调用方回收')
      }
    }

    const root = await createFromBackend(InversifyBackend)
    try {
      applied.length = 0
      await expect(applyFromBackend(root, [new Installed(), new Boom()])).rejects.toThrow(
        'apply 失败也要把 root 留给调用方回收',
      )
      // 抛错那一条不在清单里；它之前的都跑过了。
      expect(applied).toEqual(['test/installed'])
      // root 仍然可用：后端要靠它先把业务连接取出来，再卸 fiber。
      expect(root.di).toBeTruthy()
    } finally {
      await root.fiber.dispose()
    }
  })
})
