import type { Context, Fiber } from '@deepseek-ai/cordis'
import { declaredInjections, missingInjections } from './injections'

export { declaredInjections, missingInjections } from './injections'
import { nextTick, ref } from 'vue'
import { z } from 'zod'
import {
  createPluginDevFetch,
  loadPluginDev,
  pluginDevDependencies,
  pluginDevQuery,
  readPluginDevOrigin,
  type ActivePluginDev,
} from './pluginDev'

export const listing = z.object({
  safe: z.boolean(),
  online: z.boolean(),
  checkedAt: z.string().optional(),
  error: z.string().optional(),
  /** 每个插件保留的版本数；旧后端不返回时按 3 处理。 */
  retain: z.number().int().min(1).max(20).optional(),
  plugins: z.array(
    z.object({
      id: z.string().regex(/^std-plugin-[a-z0-9-]+$/),
      name: z.string(),
      version: z.string(),
      description: z.string(),
      active: z.boolean(),
      installed: z.boolean(),
      enabled: z.boolean(),
      autoUpdate: z.boolean(),
      frontend: z.boolean(),
      icon: z.string().optional(),
      sha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
      error: z.string().optional(),
      requires: z.array(z.string()),
      optional: z.array(z.string()),
    }),
  ),
})
export type Listing = z.infer<typeof listing>
export type Item = Listing['plugins'][number]

interface LoadSource {
  id: string
  url: string
}

export function createLoader(ctx: Context, canUseDev: () => boolean = () => true) {
  const loading = ref(false)
  const errors = ref(new Map<string, string>())
  const fibers: Fiber[] = []
  const started: { id: string; fiber: Fiber; declared: string[] }[] = []
  let revision = ''
  let restoreFetch: (() => void) | undefined

  function clearDevFetch() {
    restoreFetch?.()
    restoreFetch = undefined
  }

  async function clear() {
    revision = ''
    errors.value.clear()
    started.length = 0
    clearDevFetch()
    for (const fiber of fibers.splice(0).reverse()) {
      await fiber.dispose()
      await nextTick()
    }
  }

  async function resolveDev(): Promise<{ requested: boolean; dev?: ActivePluginDev; error?: string }> {
    const requested = new URL(location.href).searchParams.has(pluginDevQuery)
    if (!requested) {
      return { requested: false }
    }
    try {
      const origin = readPluginDevOrigin(location.href)
      if (!origin) {
        return { requested: false }
      }
      if (!canUseDev()) {
        throw Error('仅管理员可以启用插件源码调试')
      }
      return { requested: true, dev: await loadPluginDev(origin) }
    } catch (error) {
      return { requested: true, error: String(error) }
    }
  }

  async function update(items: Item[]) {
    const resolved = await resolveDev()
    let dev = resolved.dev
    let devError = resolved.error
    let selected: Item[]
    if (resolved.requested) {
      if (dev) {
        const closure = pluginDevDependencies(dev, items)
        if (closure.missingRequired.length) {
          devError = `缺少必须依赖：${closure.missingRequired.join('、')}`
          selected = []
          dev = undefined
        } else {
          selected = closure.items
        }
      } else {
        selected = []
      }
    } else {
      selected = items.filter((item) => item.active && item.frontend)
    }
    const next = JSON.stringify({
      mode: resolved.requested ? 'dev' : 'binary',
      binary: selected.map((item) => [item.id, item.sha256]),
      dev: dev ? { ...dev, entry: new URL(dev.entry, dev.origin).href } : null,
      devError: devError ?? null,
    })
    // 调试描述拉取失败（devError）不能当成“内容没变”：它说明这次没拿到 dev 描述，
    // 浏览器网络抖动/DNS 恢复后 15s 轮询应重试，否则会永久卡在“页面未注册”。
    if (revision === next && !devError) {
      return
    }
    loading.value = true
    try {
      await nextTick()
      await clear()
      if (devError) {
        errors.value.set('plugin-dev', devError)
      }
      const sources: LoadSource[] = selected.map((item) => ({
        id: item.id,
        url: `/modules/${item.id}/${item.sha256}/index.mjs`,
      }))
      if (dev) {
        const nativeFetch = globalThis.fetch
        const fetch = createPluginDevFetch(nativeFetch, dev, location.origin) as typeof globalThis.fetch
        globalThis.fetch = fetch
        restoreFetch = () => {
          if (globalThis.fetch === fetch) {
            globalThis.fetch = nativeFetch
          }
        }
        sources.push({ id: dev.id, url: new URL(dev.entry, dev.origin).href })
      }
      for (const source of sources) {
        try {
          const module = await import(/* @vite-ignore */ source.url)
          if (module.default?.name !== source.id) {
            throw Error('入口与清单不符')
          }
          const fiber = ctx.plugin(module.default)
          fibers.push(fiber)
          started.push({ id: source.id, fiber, declared: declaredInjections(module.default) })
          await fiber
        } catch (error) {
          errors.value.set(source.id, String(error))
        }
      }
      // 依赖缺失时 Cordis 不会报错，插件只是永远不启动。逐个体检，把静默挂起
      // 变成市场里的可见错误，否则用户只能看到「页面未注册或插件已停用」。
      for (const item of started) {
        if (item.fiber.state === 2) continue
        const missing = missingInjections(item.declared, (name) => ctx.get(name) !== undefined)
        errors.value.set(item.id, missing.length
          ? `插件未启动：宿主缺少服务 ${missing.join('、')}；该依赖不会自动出现，页面不会注册。`
          : `插件未启动（状态 ${item.fiber.state}），页面不会注册。`)
      }
      // 失败的前端入口不能把当前摘要记成“已加载”。市场会定时刷新清单，
      // 下一次刷新应重新尝试拉取/挂载失败插件（例如制品刚上传后浏览器
      // 短暂网络错误）。否则 revision 命中后永远不会重试，只能手工刷新整页。
      revision = [...errors.value.keys()].some((key) => key !== 'plugin-dev') ? '' : next
    } finally {
      loading.value = false
    }
  }
  ctx.effect(() => clear)
  return { update, loading, errors }
}
