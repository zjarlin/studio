import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend, di } from '../backend/index.ts'
import { createHostContainer, type DiContainerHandle } from '../backend/container.ts'

/**
 * `di` 视图的唯一契约：**它就是 `ctx.di`，只是换了个拿法**，不多一分状态。
 *
 * 四条必须同时成立：
 *
 * 1. `get(token)` = `ctx.di.get(token)`（必选，未装配 / 多绑定都抛）；
 * 2. `get(token, { optional: true })` = `ctx.di.get(token, { optional: true })`（未装配 `undefined`）；
 * 3. `getAll(token)` = `ctx.di.getAll(token)`（无绑定是空数组）；
 * 4. 宿主装卸后，同一个 `di` 常量自动指向新解析器（它是视图，不是快照）。
 *
 * 名字与签名都对齐 `ctx.di`：调用点可以在两者之间机械搬运，不需要换一套方法名。
 * 单宿主进程里两者逐实例相同；多宿主并存时 `di` 跟最后安装的那个（见末条用例）。
 */
const TOKEN = Symbol.for('test:di:token') as unknown as symbol & {
  readonly __serviceType?: { readonly id: string }
}
const OTHER = Symbol.for('test:di:other') as unknown as symbol & {
  readonly __serviceType?: { readonly id: string }
}

// 编译期契约：读方法签名必须与容器句柄逐字相同（任一侧漂移，tsc 立刻红）。
const readShape: Pick<DiContainerHandle, 'get' | 'getAll'> = di

describe('di 视图', () => {
  test('读签名与 DiContainerHandle 的读半边同形', () => {
    expect(typeof readShape.get).toBe('function')
    expect(typeof readShape.getAll).toBe('function')
    expect(readShape).toBe(di)
  })

  test('真宿主里与 ctx.di 读同一个对象（名字不是比喻）', async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBackend)
    try {
      root.di.bindInstance(TOKEN, { id: 'root' })
      expect(di.get(TOKEN)).toBe(root.di.get(TOKEN))
      expect(di.getAll(TOKEN)[0]).toBe(root.di.getAll(TOKEN)[0])
      expect(di.get(TOKEN, { optional: true })).toBe(root.di.get(TOKEN, { optional: true }))
    } finally {
      await fiber.dispose()
    }
  })

  test('多宿主并存：各自的 ctx.di 答自己的话，di 跟最后安装的那个', async () => {
    const first = new Context()
    const firstFiber = await first.plugin(InversifyBackend)
    const second = new Context()
    const secondFiber = await second.plugin(InversifyBackend)
    try {
      first.di.bindInstance(TOKEN, { id: 'first' })
      second.di.bindInstance(TOKEN, { id: 'second' })
      // 两棵树各自答自己的话 —— Cordis 的 `ctx.di` 不是进程级单例。
      expect(first.di.get(TOKEN).id).toBe('first')
      expect(second.di.get(TOKEN).id).toBe('second')
      // `di` 是「当前答话的那个」：最后安装的宿主。
      expect(di.get(TOKEN).id).toBe('second')
    } finally {
      await firstFiber.dispose()
      await secondFiber.dispose()
    }
  })

  test('没有宿主时：installed=false，get 抛、getAll 空、optional 读=undefined', () => {
    expect(di.installed).toBe(false)
    expect(di.getAll(TOKEN)).toEqual([])
    expect(di.get(TOKEN, { optional: true })).toBeUndefined()
    expect(() => di.get(TOKEN)).toThrow(/未装配服务/)
  })

  test('单绑定：get / optional 读 / getAll 三种读法一致', () => {
    const host = createHostContainer()
    try {
      host.bindInstance(TOKEN, { id: 'a' })
      expect(di.installed).toBe(true)
      expect(di.get(TOKEN)).toEqual({ id: 'a' })
      expect(di.get(TOKEN, { optional: true })).toEqual({ id: 'a' })
      expect(di.getAll(TOKEN)).toEqual([{ id: 'a' }])
    } finally {
      host.dispose()
    }
  })

  test('多绑定：get / optional 读抛歧义，getAll 原样返回（不静默挑一个）', () => {
    const host = createHostContainer()
    try {
      host.container.bind(TOKEN as never).toConstantValue({ id: 'a' } as never)
      host.container.bind(TOKEN as never).toConstantValue({ id: 'b' } as never)
      expect(() => di.get(TOKEN)).toThrow(/多个绑定/)
      expect(() => di.get(TOKEN, { optional: true })).toThrow(/多个绑定/)
      expect(di.getAll(TOKEN).map((item) => item.id)).toEqual(['a', 'b'])
    } finally {
      host.dispose()
    }
  })

  test('宿主换人：同一个常量跟着指向最后安装的解析器；卸载后回到空态', () => {
    const first = createHostContainer()
    first.bindInstance(TOKEN, { id: 'first' })
    const second = createHostContainer()
    second.bindInstance(OTHER, { id: 'second' })

    try {
      // LIFO：后装的答话。
      expect(di.get(OTHER)).toEqual({ id: 'second' })
      expect(di.get(TOKEN, { optional: true })).toBeUndefined()

      // 乱序卸载（先卸第一个）不影响栈顶。
      first.dispose()
      expect(di.get(OTHER)).toEqual({ id: 'second' })
      expect(di.installed).toBe(true)

      second.dispose()
      expect(di.installed).toBe(false)
      expect(di.getAll(OTHER)).toEqual([])
    } finally {
      first.dispose()
      second.dispose()
    }
  })

  test('视图没有写入口：对象上不存在 bind / bindInstance / contribute', () => {
    expect(Object.keys(di).sort()).toEqual(['get', 'getAll', 'installed'])
    const facade = di as unknown as Record<string, unknown>
    expect(facade.bindInstance).toBeUndefined()
    expect(facade.contribute).toBeUndefined()
    expect(facade.bind).toBeUndefined()
  })
})
