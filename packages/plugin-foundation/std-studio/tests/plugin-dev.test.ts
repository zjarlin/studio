import { expect, test } from 'bun:test'
import {
  createPluginDevFetch,
  loadPluginDev,
  matchesPluginDevRoute,
  pluginDevDependencies,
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
    item('std-plugin-lowcode'),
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
