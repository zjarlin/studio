import { expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import type { PluginMarketManifest } from '@zjarlin/plugin-market/shared'
import {
  HOST_REQUEST_CLIENT,
  HOST_REQUEST_CLIENT_NAME,
  type RequestClient,
} from '@zjarlin/http'
import { MemoryService } from '../shared/service.ts'
import registration from '../frontend/cordis-plugin.ts'

/**
 * 「装才有、卸就没」——随心记热插拔的可观测判据。
 *
 * 改造前 `shared/api.ts` 用 `@Single(MemoryService)` 在宿主启动期**无条件**绑定，
 * 于是市场里「卸载」只是标签变化：容器里那份实现还在，页面照旧能开。
 * 生命周期现在归市场 Fiber：装 = 在 Fiber 上绑，卸 = 随 Fiber 一起解绑。
 *
 * 入口是 `frontend/cordis-plugin.ts` 而不是 `../di.ts`：后者已退化为
 * 「默认实现从哪来」的导出点（给不跑市场、装完就不卸的宿主），不含绑定动作。
 */

const request = {
  get: async () => ({}),
  post: async () => ({}),
  postOriginal: async () => ({}),
  put: async () => ({}),
  delete: async () => ({}),
  download: async () => new Blob(),
  upload: async () => ({})
} as unknown as RequestClient

/**
 * 走一遍市场的真实两步：登记清单 → 按清单装载实现。
 *
 * 真实链路是 `pluginMarketRuntime` 提供 `plugin-market` 服务，市场在 `install()` 里
 * `ctx.plugin(manifest.plugin)`；这里只需要「清单长什么样」与「实现被真的装载」两点，
 * 所以市场用只记录清单的桩。
 */
async function installEntry(root: Context): Promise<{ entry: Fiber; market: Fiber }> {
  let manifest: PluginMarketManifest | undefined
  const market = await root.plugin({
    name: 'test/plugin-market',
    apply(ctx) {
      ctx.provide('plugin-market', {
        records: { value: [] },
        register: (next: PluginMarketManifest) => {
          manifest = next
        }
      } as never)
    }
  })
  await root.plugin(registration)
  if (!manifest?.plugin) throw new Error('市场清单里没有实现插件')
  const entry = await root.plugin(manifest.plugin, manifest.config)
  return { entry, market }
}

function serviceOf(root: Context): MemoryService | undefined {
  const services = root.di.getAll(MemoryService)
  expect(services.length).toBeLessThanOrEqual(1)
  return services[0]
}

test('未装市场条目时解析不到随心记服务（不再有启动期无条件绑定）', async () => {
  const root = new Context()
  const di = await root.plugin(InversifyBackend)
  try {
    root.di.bindInstance(HOST_REQUEST_CLIENT, request, { cordisName: HOST_REQUEST_CLIENT_NAME })
    expect(root.di.getAll(MemoryService)).toHaveLength(0)
  } finally {
    await di.dispose()
  }
})

test('装上条目后绑定唯一实现，卸载后立刻解绑', async () => {
  const root = new Context()
  const di = await root.plugin(InversifyBackend)
  root.di.bindInstance(HOST_REQUEST_CLIENT, request, { cordisName: HOST_REQUEST_CLIENT_NAME })
  const { entry, market } = await installEntry(root)

  const service = serviceOf(root)
  expect(service).toBeDefined()
  expect(typeof service!.listSpaces).toBe('function')

  await entry.dispose()
  expect(serviceOf(root)).toBeUndefined()
  await market.dispose()
  await di.dispose()
})

test('重复装卸两次不会留下重复绑定', async () => {
  const root = new Context()
  const di = await root.plugin(InversifyBackend)
  root.di.bindInstance(HOST_REQUEST_CLIENT, request, { cordisName: HOST_REQUEST_CLIENT_NAME })
  for (let round = 0; round < 2; round += 1) {
    const { entry, market } = await installEntry(root)
    expect(serviceOf(root)).toBeDefined()
    await entry.dispose()
    expect(serviceOf(root)).toBeUndefined()
    await market.dispose()
  }
  await di.dispose()
})

test('市场清单声明拥有 memory/index 这一页', async () => {
  let manifest: PluginMarketManifest | undefined
  const root = new Context()
  const market = await root.plugin({
    name: 'test/plugin-market',
    apply(ctx) {
      ctx.provide('plugin-market', {
        records: { value: [] },
        register: (next: PluginMarketManifest) => {
          manifest = next
        }
      } as never)
    }
  })
  await root.plugin(registration)
  expect(manifest?.id).toBe('memory/workspace')
  expect(manifest?.defaultEnabled).toBe(true)
  expect(manifest?.pages).toEqual(['memory/index'])
  await market.dispose()
})
