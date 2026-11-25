import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'

/**
 * 「不用 Inversify 时，怎么拿到插件清单与服务清单」的活契约。
 *
 * 这两件事在 Cordis 里本来就存在（`ctx.registry` / `ctx.reflect`），但它们的形状很容易
 * 被误判成「必须靠 `getAll(...)` 才有目录」：
 *
 *   - `registry` 记的是**插件**（plugin callback → runtime），`di.getAll` 记的是**服务**；
 *   - `registry` 每次读都是新代理，`===` 不稳定，但共享同一份内部 Map；
 *   - 对象字面量 `{ apply() {} }` 的 key 是 `apply`，Cordis 把 `name === 'apply'` 归一成
 *     `undefined`，所以**插件必须显式写 `name`**，否则清单里没有可读名字；
 *   - 类插件的 name 是**类名**，生产构建会被压短，不能当稳定 id；
 *   - 最后一个 fiber dispose 后 runtime 记录会被移除（清单是「活着的」，不是历史）。
 *
 * 这些断言的意义在于：写「列出所有插件」的运维面板 / 诊断脚本时，不 import Inversify
 * 也能拿到清单；而拿不到名字时，故障点在上面四条里，不在 Cordis 的 API 里。
 */

class AlphaPlugin {
  constructor(readonly ctx: Context) {}
}

const namedObject = {
  name: 'beta-plugin',
  apply(_ctx: Context): void {}
}

const anonymousObject = {
  apply(_ctx: Context): void {}
}

const functionPlugin = (_ctx: Context): void => {}
Object.defineProperty(functionPlugin, 'name', { value: 'gamma-plugin' })

const boot = async (): Promise<Context> => {
  const root = new Context()
  await Promise.all([
    root.plugin(AlphaPlugin),
    root.plugin(namedObject),
    root.plugin(anonymousObject),
    root.plugin(functionPlugin)
  ])
  return root
}

describe('不用 Inversify 时的插件清单', () => {
  test('size / keys / values / entries / forEach 都能枚举到全部插件', async () => {
    const root = await boot()
    // 四个插件都只注册了一次 fiber。
    expect(root.registry.size).toBe(4)
    expect([...root.registry.keys()]).toHaveLength(4)
    expect([...root.registry.values()].every((runtime) => runtime.fibers.length === 1)).toBe(true)
    expect([...root.registry.entries()]).toHaveLength(4)
    let visited = 0
    root.registry.forEach(() => visited++)
    expect(visited).toBe(4)
  })

  test('registry 每次读是新代理，但共享同一份内部状态', async () => {
    const root = await boot()
    // `===` 不稳定，所以不要把它存下来当 key 或做相等判断。
    expect(root.registry).not.toBe(root.registry)
    expect(root.registry.size).toBe(root.registry.size)
    expect(Object.getPrototypeOf(root.registry)).toBe(Object.getPrototypeOf(root.registry))
  })

  test('插件的可读名字来自 plugin.name；没写的就查不到名字', async () => {
    const root = await boot()
    const names = [...root.registry.values()].map((runtime) => runtime.name)
    expect(names).toContain('beta-plugin')
    expect(names).toContain('gamma-plugin')
    // 类插件以类本身为 key，runtime.name 取类名：能读，但**不能当稳定 id**
    // （生产构建会把 `AlphaPlugin` 压成 `vo` / `SH` 这类短名）。
    expect(names).toContain('AlphaPlugin')
    // 没写 `name` 的对象字面量：key 是 `apply`，Cordis 归一成 undefined。
    expect(names).toContain(undefined)
    // 想拿清单做展示/开关的插件必须显式写 `name` —— 这条不是风格建议。
    expect(names.filter((name) => typeof name === 'string')).toHaveLength(3)
  })

  test('清单是「活着的」：最后一个 fiber 卸载后记录被移除', async () => {
    const root = await boot()
    const before = root.registry.size
    const fiber = root.plugin(namedObject)
    await fiber
    // 同一个插件再装一次：只有一个 runtime 记录，两个 fiber。
    expect(root.registry.size).toBe(before)
    const runtime = root.registry.get(namedObject)
    expect(runtime?.fibers.length).toBe(2)

    await fiber.dispose()
    expect(root.registry.get(namedObject)?.fibers.length).toBe(1)

    await root.registry.delete(namedObject)
    expect(root.registry.has(namedObject)).toBe(false)
    expect(root.registry.size).toBe(before - 1)
  })

  test('服务清单走 ctx.reflect.props，不需要容器的 getAll', async () => {
    const root = new Context()
    root.provide('demo:service', { hello: 1 })
    const serviceNames = Object.entries(root.reflect.props)
      .filter(([, property]) => property.type === 'service')
      .map(([name]) => name)
    expect(serviceNames).toEqual(['demo:service'])
    expect(root.get('demo:service')).toEqual({ hello: 1 })
    // 插件清单与服务清单是两张表：provide 不会往 registry 里塞条目。
    expect(root.registry.size).toBe(0)
  })
})
