import { expect, test } from 'bun:test'
import {
  createPluginDevFetch,
  devEntryUrl,
  loadPluginDev,
  makeDevStampClock,
  matchesPluginDevRoute,
  pluginDevDependencies,
  pluginDevDisabledReason,
  readPluginDevOrigin,
} from '../frontend/kernel/pluginDev'

test('普通底座地址不启用插件调试', () => {
  expect(readPluginDevOrigin('http://192.168.31.252:48120/#/scada')).toBeUndefined()
})

test('调试地址只接受完整来源，且与宿主同主机或回环地址', () => {
  expect(readPluginDevOrigin('http://192.168.31.252:48120/?pluginDev=http://192.168.31.252:5176')).toBe('http://192.168.31.252:5176')
  expect(readPluginDevOrigin('http://127.0.0.1:48120/?pluginDev=http://localhost:5176')).toBe('http://localhost:5176')
  expect(() => readPluginDevOrigin('http://192.168.31.252:48120/?pluginDev=http://example.com:5176')).toThrow('同主机')
  expect(() => readPluginDevOrigin('http://192.168.31.252:48120/?pluginDev=http://192.168.31.252:5176/frontend/plugin.ts')).toThrow('只填写来源')
})

test('只把调试插件声明的后端路径转到本地服务', () => {
  expect(matchesPluginDevRoute('/api/plugins/iot/scada-asset/state', ['/iot/scada-asset/*'])).toBe(true)
  expect(matchesPluginDevRoute('/api/plugins/iot/product/page', ['/iot/product/*'])).toBe(true)
  expect(matchesPluginDevRoute('/api/plugins/mobile/overview', ['/mobile/overview'])).toBe(true)
  expect(matchesPluginDevRoute('/api/plugins/mobile/overview', ['/mobile/other'])).toBe(false)
  expect(matchesPluginDevRoute('/api/market', ['/mobile/overview'])).toBe(false)
})

test('调试 fetch 只改写命中插件的请求并保留路径与查询串', async () => {
  const calls: Array<{ input: string | URL | Request; init?: RequestInit }> = []
  const nativeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ input, init })
    return new Response('ok')
  }) as typeof fetch
  const fetch = createPluginDevFetch(nativeFetch, {
    origin: 'http://192.168.31.252:5176',
    routes: ['/iot/scada-asset/*'],
  }, 'http://192.168.31.252:48120')
  await fetch('/api/plugins/iot/scada-asset/runtime?page=home', { method: 'GET' })
  await fetch('/api/market')
  expect(String(calls[0]?.input)).toBe('http://192.168.31.252:5176/api/plugins/iot/scada-asset/runtime?page=home')
  expect(calls[0]?.init?.method).toBe('GET')
  expect(String(calls[1]?.input)).toBe('/api/market')
})

test('读取并校验开发服务清单', async () => {
  const dev = await loadPluginDev('http://192.168.31.252:5176', (async () => Response.json({
    id: 'std-plugin-scada', name: 'SCADA', version: '0.2.10', entry: '/frontend/plugin.ts', routes: ['/iot/scada-asset/*'],
  })) as typeof fetch)
  expect(dev.id).toBe('std-plugin-scada')
  expect(new URL(dev.entry, dev.origin).href).toBe('http://192.168.31.252:5176/frontend/plugin.ts')
  // 清单请求必须带时间戳，否则浏览器缓存的旧 entry/routes 会让调试一直指向旧模块。
  const listed: string[] = []
  await loadPluginDev('http://192.168.31.252:5176', (async (input: string | URL | Request) => {
    listed.push(String(input))
    return Response.json({ id: 'std-plugin-scada', name: 'SCADA', version: '0.2.10', entry: '/frontend/plugin.ts', routes: [] })
  }) as typeof fetch)
  expect(listed).toHaveLength(1)
  expect(new URL(listed[0]!).searchParams.get('t')).toMatch(/^\d+$/)
  await expect(loadPluginDev('http://192.168.31.252:5176', (async () => new Response('not found', { status: 404 })) as typeof fetch))
    .rejects.toThrow('HTTP 404')
})

test('调试插件只选择自身依赖的已激活前端，顺序先依赖后依赖方', () => {
  const item = (id: string, extra: Partial<{ active: boolean; frontend: boolean; requires: string[]; optional: string[] }> = {}) => ({
    id, active: true, frontend: true, requires: [], optional: [], ...extra,
  })
  const items = [
    item('std-plugin-iot'),
    item('std-plugin-scada', { optional: ['std-plugin-iot'] }),
    item('std-plugin-mobile', { requires: ['std-plugin-iot'], optional: ['std-plugin-scada'] }),
  ]
  expect(pluginDevDependencies({
    id: 'std-plugin-scada', requires: [], optional: ['std-plugin-iot'],
  }, items).items.map((row) => row.id)).toEqual(['std-plugin-iot'])
  expect(pluginDevDependencies({
    id: 'std-plugin-mobile', requires: ['std-plugin-iot'], optional: ['std-plugin-scada'],
  }, items).items.map((row) => row.id)).toEqual(['std-plugin-iot', 'std-plugin-scada'])
  expect(pluginDevDependencies({
    id: 'std-plugin-iot', requires: [], optional: [],
  }, items).items.map((row) => row.id)).toEqual([])
})

test('调试模块戳单调递增：同一毫秒内连取两次也不相等', () => {
  const clock = makeDevStampClock(() => 1_700_000_000_000)
  const first = clock()
  const second = clock()
  expect(second).toBeGreaterThan(first)
  // 时间倒退也必须继续变大，否则同 URL 会复用旧模块实例。
  const clock2 = makeDevStampClock(() => 0)
  const a = clock2()
  const b = clock2()
  expect(b).toBeGreaterThan(a)
  // 入口 URL 带戳，且戳不同则 URL 不同（ESM 按 URL 缓存模块实例）。
  const u1 = devEntryUrl('/frontend/entry/plugin.ts', 'http://192.168.31.252:5176', first)
  const u2 = devEntryUrl('/frontend/entry/plugin.ts', 'http://192.168.31.252:5176', second)
  expect(u1).not.toBe(u2)
  expect(new URL(u1).searchParams.get('t')).toBe(String(first))
})

test('调试目标在插件市场被停用后拒绝加载，未安装或启用时允许', () => {
  const item = (over: Partial<{ installed: boolean; enabled: boolean }>) => ({
    id: 'std-plugin-scada', name: 'SCADA 画面工作台', installed: true, enabled: true, ...over,
  })
  expect(pluginDevDisabledReason({ id: 'std-plugin-scada' }, [item({ enabled: false })])).toContain('已停用')
  expect(pluginDevDisabledReason({ id: 'std-plugin-scada' }, [item({})])).toBeUndefined()
  // 本地还没上传制品时仍按源码调试。
  expect(pluginDevDisabledReason({ id: 'std-plugin-scada' }, [item({ installed: false })])).toBeUndefined()
  expect(pluginDevDisabledReason({ id: 'std-plugin-scada' }, [])).toBeUndefined()
})

test('必须依赖缺失或未激活时拒绝，未激活的可选依赖跳过', () => {
  const items = [
    { id: 'std-plugin-iot', active: false, frontend: true, requires: [], optional: [] },
    { id: 'std-plugin-scada', active: true, frontend: true, requires: [], optional: [] },
  ]
  expect(pluginDevDependencies({
    id: 'std-plugin-mobile', requires: ['std-plugin-iot'], optional: ['std-plugin-scada'],
  }, items)).toMatchObject({
    items: [{ id: 'std-plugin-scada' }],
    missingRequired: ['std-plugin-iot'],
  })
  expect(pluginDevDependencies({
    id: 'std-plugin-other', requires: [], optional: ['std-plugin-iot'],
  }, items)).toEqual({ items: [], missingRequired: [] })
})
