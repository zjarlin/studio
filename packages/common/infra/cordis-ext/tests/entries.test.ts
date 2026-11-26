import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend, InversifyBridgeBase as BackendBase, Single } from '../backend/index.ts'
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
        expect(root.di.useService(Probe).value).toBe('probe')
        expect(root.get('di')?.name).toBe('di')
      } finally {
        await fiber.dispose()
      }
    }
  })

  test('前端入口不再用星号导出，避免把后端桥接顺带带出去', () => {
    const source = readFileSync(new URL('../frontend/index.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(source).not.toContain('export *')
  })
})
