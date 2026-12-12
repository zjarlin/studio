import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { Component, InversifyBackend, InversifyBridgeBase as BackendBase, Single } from '../backend/index.ts'
import { createHostContainer } from '../backend/container.ts'
import { InversifyBridgeBase as FrontendBase, InversifyUi } from '../frontend/index.ts'

/**
 * 两半边的入口契约。
 *
 * 这条用例挡的是「拆着拆着又合并回去」：只要有人把 `frontend/index.ts` 改回
 * `export * from '../backend/index.ts'`，或者把容器实现复制一份到前端，
 * 下面关于「同一个基类」「入口互不导出对方桥接」的断言就会红。
 */

@Single()
class Probe {
  readonly value = 'probe'
}

describe('cordis-ext 两半边入口', () => {
  test('两个桥接是同一份实现的两个具名子类', () => {
    expect(BackendBase).toBe(FrontendBase)
    expect(InversifyBackend.prototype instanceof BackendBase).toBe(true)
    expect(InversifyUi.prototype instanceof BackendBase).toBe(true)
    expect(InversifyBackend).not.toBe(InversifyUi)
    // 服务名必须一致：`ctx.di` 在两半边的插件里是同一个服务名。
    expect(InversifyBackend.provide).toBe('di')
    expect(InversifyUi.provide).toBe('di')
  })

  test('后端入口不导出 UI 桥接，前端入口不导出后端桥接', async () => {
    const backend = await import('../backend/index.ts')
    const frontend = await import('../frontend/index.ts')
    expect('InversifyBackend' in backend).toBe(true)
    expect('InversifyUi' in backend).toBe(false)
    expect('InversifyUi' in frontend).toBe(true)
    expect('InversifyBackend' in frontend).toBe(false)
  })

  test('两半边各自能装载同一个注册表里的 provider', async () => {
    for (const plugin of [InversifyBackend, InversifyUi]) {
      const root = new Context()
      const fiber = await root.plugin(plugin)
      try {
        expect(root.di.get(Probe).value).toBe('probe')
        expect(root.get('di')?.name).toBe('di')
      } finally {
        await fiber.dispose()
      }
    }
  })

  /**
   * 读入口的**名称集合**本身就是契约：同一操作曾经有三个名字
   * （`get` / `useService` / `getOptional`，以及 `getAll` / `useAll` / `resolve`），
   * 调用点分不出哪个要 `.value`、哪个在缺绑定时抛错。改名不是重命名癖 ——
   * 这四条断言让「又加一个同义别名」在评审前就红。
   */
  test('容器只暴露 get / getAll 两个读入口，同义别名不得回流', async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBackend)
    try {
      // 从实例往上走到「容器读入口所在的原型」：跳过 Cordis `Service` 那一层，
      // 只检查我们自己声明的函数（`name`、`ctx` 之类不是读入口，不算违规）。
      const bridgeProto = Object.getPrototypeOf(BackendBase.prototype)
      const names: string[] = []
      for (let proto = Object.getPrototypeOf(root.di); proto && proto !== bridgeProto; proto = Object.getPrototypeOf(proto)) {
        for (const key of Object.getOwnPropertyNames(proto)) {
          if (key !== 'constructor' && typeof proto[key] === 'function') names.push(key)
        }
      }
      expect(names).toContain('get')
      expect(names).toContain('getAll')
      for (const banned of ['useService', 'useAll', 'getOptional', 'resolve']) {
        expect(names).not.toContain(banned)
      }
    } finally {
      await fiber.dispose()
    }
  })

  /**
   * 写入口两侧同名：无 Cordis 句柄上曾经叫 `bind`，与 Inversify 原生的链式
   * `container.bind(token).toConstantValue(...)` 撞了前缀 —— 两者签名不同、语义不同，
   * 读代码时分不清。现在两个宿主都叫 `bindInstance`（替换）/ `contribute`（追加）。
   */
  test('无 Cordis 句柄的写入口与 Cordis 宿主同名，不再是 bind', () => {
    const handle = createHostContainer()
    try {
      for (const name of ['bindInstance', 'contribute', 'get', 'getAll', 'dispose']) {
        expect(typeof (handle as unknown as Record<string, unknown>)[name]).toBe('function')
      }
      // `bind` 留给原生容器的链式 API；句柄上不该再有一个同名但语义不同的方法。
      expect((handle as unknown as Record<string, unknown>).bind).toBeUndefined()
      // 行为与 Cordis 宿主同一条判据：重复绑定是替换，不是追加。
      handle.bindInstance(Probe, { value: 'first' } as never)
      handle.bindInstance(Probe, { value: 'second' } as never)
      expect(handle.getAll(Probe)).toHaveLength(1)
      expect((handle.get(Probe) as { value: string }).value).toBe('second')
    } finally {
      handle.dispose()
    }
  })

  /**
   * 共享入口是浏览器/移动侧取装饰器的唯一来源：它必须转出同一批函数对象
   * （同一份注册表），且**不能**顺带把 Cordis 宿主桥接或 `apply` 带出去。
   * 功能包 `shared/api.ts` 曾经 import `@zjarlin/cordis-ext/backend`，
   * 正是 `plugin-backend-import` 拦下的依赖方向。
   */
  test('共享入口只转出装饰器，不泄漏宿主桥接', async () => {
    const shared = await import('../shared/index.ts')
    expect(shared.Single).toBe(Single)
    expect(shared.Component).toBe(Component)
    expect(shared.inject).toBeTypeOf('function')
    expect(shared.optionalInject).toBeTypeOf('function')
    expect('InversifyBackend' in shared).toBe(false)
    expect('InversifyUi' in shared).toBe(false)
    expect('apply' in shared).toBe(false)
  })

  test('共享入口源码不 import 后端宿主入口或 Cordis', () => {
    const source = readFileSync(new URL('../shared/index.ts', import.meta.url), 'utf8')
    expect(source).not.toContain('../backend/index.ts')
    expect(source).not.toContain('@deepseek-ai/cordis')
  })

  test('前端入口不再用星号导出，避免把后端桥接顺带带出去', () => {
    const source = readFileSync(new URL('../frontend/index.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(source).not.toContain('export *')
  })
})
