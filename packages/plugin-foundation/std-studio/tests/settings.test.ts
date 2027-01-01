import { test, expect } from 'bun:test'
import { reactive } from 'vue'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { UserSettingsStore } from '../backend/service/user-settings.ts'
import { defaultSettings, normalizeSettings, type Settings } from '../frontend/plugins/settings/model.ts'
import { createSettingsPreferences } from '../frontend/plugins/settings/preferences.ts'

test('缺少服务端持久化入口时直接抛错，不允许退回本地缓存', () => {
  const settings = reactive<Settings>(defaultSettings())
  expect(() => createSettingsPreferences(settings, undefined as unknown as Parameters<typeof createSettingsPreferences>[1])).toThrow('SettingsPersistencePort 未装配')
})

test('设置按租户和账号落入数据库，匿名身份共享同一份记录', async () => {
  const db: HostDatabase = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const store = new UserSettingsStore(db)
    await store.init()
    expect(await store.load('default', 'anonymous')).toBeNull()
    await store.save('default', 'anonymous', { title: 'SCADA' })
    expect(await store.load('default', 'anonymous')).toEqual({ title: 'SCADA' })
    expect(await store.load('default', 'alice')).toBeNull()
    expect(await store.load('other', 'anonymous')).toBeNull()
    await expect(store.save('default', 'anonymous', [])).rejects.toThrow('设置必须是 JSON 对象')
  } finally {
    await db.close()
  }
})

test('设置读取命中 LRU 缓存，写入后立即刷新当前进程缓存', async () => {
  let raw: string | null = null
  let reads = 0
  const db = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.startsWith('SELECT value')) {
        reads += 1
        return raw === null ? [] : [{ value: raw }]
      }
      if (sql.startsWith('INSERT INTO studio_user_setting')) {
        raw = String(params[3])
      }
      return []
    },
  } as unknown as HostDatabase
  const store = new UserSettingsStore(db)
  await store.init()
  expect(await store.load('default', 'anonymous')).toBeNull()
  expect(await store.load('default', 'anonymous')).toBeNull()
  expect(reads).toBe(1)

  await store.save('default', 'anonymous', { title: 'SCADA' })
  expect(await store.load('default', 'anonymous')).toEqual({ title: 'SCADA' })
  expect(reads).toBe(1)
})

test('设置修改立即写服务器，服务器变化可重新读取且不会反向触发保存', async () => {
  const settings = reactive<Settings>(defaultSettings())
  const calls: { path: string; method?: string; body?: BodyInit }[] = []
  let remote: Record<string, unknown> | null = null
  const preferences = createSettingsPreferences(settings, async (path, body, method) => {
    calls.push({ path, method, body })
    if (method === 'PUT') {
      remote = JSON.parse(String(body)) as Record<string, unknown>
      return true
    }
    return remote
  })

  settings.title = 'SCADA'
  await Bun.sleep(0)
  expect(calls.at(-1)?.method).toBe('PUT')
  expect(remote?.title).toBe('SCADA')

  remote = { title: '数据库标题' }
  const writes = calls.filter(call => call.method === 'PUT').length
  await preferences.load()
  expect(settings.title).toBe('数据库标题')
  expect(calls.filter(call => call.method === 'PUT')).toHaveLength(writes)
  preferences.dispose()
})

test('保存失败保留待保存状态并可在恢复后重试', async () => {
  const settings = reactive<Settings>(defaultSettings())
  const calls: string[] = []
  let fail = true
  const preferences = createSettingsPreferences(settings, async (_path, _body, method) => {
    calls.push(method ?? 'GET')
    if (method === 'PUT' && fail) {
      throw new Error('数据库不可用')
    }
    return true
  })

  settings.themeColor = '#123456'
  await Bun.sleep(0)
  expect(calls.filter(method => method === 'PUT')).toHaveLength(1)
  fail = false
  await preferences.sync()
  expect(calls.filter(method => method === 'PUT')).toHaveLength(2)
  preferences.dispose()
})


test('设置层不写死皮肤清单，任意已装配的皮肤标识都可持久化', () => {
  const normalized = normalizeSettings({ uiStyle: 'acme' }, defaultSettings())
  expect(normalized.uiStyle).toBe('acme')
})
