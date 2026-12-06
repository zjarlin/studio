import { expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import type { PluginMarketManifest } from '@zjarlin/plugin-market/shared'
import { HOST_REQUEST_CLIENT, HOST_REQUEST_CLIENT_NAME, type RequestClient } from '@zjarlin/http'
import { FilePreviewService } from '../shared/service.ts'
import registration from '../frontend/cordis-plugin.ts'

/**
 * 「装才有、卸就没」——文件预览热插拔的可观测判据。
 *
 * 与 `@zjarlin/memory-ui` / `@zjarlin/tunnel-ui` 同一份契约：服务绑定写在这**次安装的
 * Fiber** 上，市场里卸载会连同 HTTP 实现一起解绑；`pages` 让侧栏入口与路由一起消失。
 *
 * 反向验证过的陷阱：`shared/api.ts` 上的 `@Single(FilePreviewService)` 只负责
 * 「不跑市场也不卸」的宿主能直接拿到实现，**不**负责这里的绑定 —— 如果把它当成
 * 安装点，卸载就只让卡片变回「安装」，页面照旧能开（本仓实测过）。
 */

const request = {
  get: async () => ({}),
  post: async () => ({}),
  postOriginal: async () => ({}),
  put: async () => ({}),
  delete: async () => ({}),
  download: async () => new Blob(),
  upload: async () => ({}),
} as unknown as RequestClient

async function installEntry(root: Context): Promise<{ entry: Fiber; market: Fiber }> {
  let manifest: PluginMarketManifest | undefined
  const market = await root.plugin({
    name: 'test/plugin-market',
    apply(ctx) {
      ctx.provide('plugin-market', {
        records: { value: [] },
        register: (next: PluginMarketManifest) => {
          manifest = next
        },
      } as never)
    },
  })
  await root.plugin(registration)
  if (!manifest?.plugin) throw new Error('市场清单里没有实现插件')
  const entry = await root.plugin(manifest.plugin, manifest.config)
  return { entry, market }
}

function serviceOf(root: Context): FilePreviewService | undefined {
  const services = root.di.getAll(FilePreviewService)
  expect(services.length).toBeLessThanOrEqual(1)
  return services[0]
}

test('未装市场条目时解析不到文件预览服务（没有启动期无条件绑定）', async () => {
  const root = new Context()
  const di = await root.plugin(InversifyBackend)
  try {
    root.di.bindInstance(HOST_REQUEST_CLIENT, request, { cordisName: HOST_REQUEST_CLIENT_NAME })
    expect(root.di.getAll(FilePreviewService)).toHaveLength(0)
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
  expect(typeof service!.capabilities).toBe('function')
  expect(typeof service!.history).toBe('function')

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

test('市场清单声明拥有 file-preview/index 这一页', async () => {
  let manifest: PluginMarketManifest | undefined
  const root = new Context()
  const market = await root.plugin({
    name: 'test/plugin-market',
    apply(ctx) {
      ctx.provide('plugin-market', {
        records: { value: [] },
        register: (next: PluginMarketManifest) => {
          manifest = next
        },
      } as never)
    },
  })
  await root.plugin(registration)
  expect(manifest?.id).toBe('file-preview/workspace')
  expect(manifest?.defaultEnabled).toBe(true)
  expect(manifest?.pages).toEqual(['file-preview/index'])
  await market.dispose()
})
