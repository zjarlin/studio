import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { ValStore } from '../backend/store.ts'

describe('ValStore', () => {
  let store: ValStore

  beforeEach(() => {
    store = new ValStore(':memory:')
  })

  afterEach(() => {
    store.close()
  })

  test('创建后版本为 1、默认启用', () => {
    const val = store.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'export default () => new Response("ok")' })
    expect(val.revision).toBe(1)
    expect(val.enabled).toBe(true)
    expect(val.schedule).toBeNull()
    expect(store.activeRevision('demo')?.code).toContain('new Response')
  })

  test('cron 型保存调度表达式', () => {
    const val = store.create({ id: 'beat', name: 'Beat', trigger: 'cron', code: 'x', schedule: '@every 30' })
    expect(val.trigger).toBe('cron')
    expect(val.schedule).toBe('@every 30')
  })

  test('发布新版本号递增', () => {
    store.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'v1' })
    expect(store.saveRevision('demo', 'v2')).toBe(2)
    expect(store.activeRevision('demo')?.code).toBe('v2')
    expect(store.getRevision('demo', 1)?.code).toBe('v1')
  })

  test('回滚重新发布旧源码', () => {
    store.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'v1' })
    store.saveRevision('demo', 'v2')
    expect(store.rollback('demo', 1)).toBe(3)
    expect(store.activeRevision('demo')?.code).toBe('v1')
    expect(store.listRevisions('demo').map((r) => r.revision)).toEqual([3, 2, 1])
  })

  test('改名与启停', () => {
    store.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'x' })
    store.rename('demo', '新名字')
    store.setEnabled('demo', false)
    const val = store.get('demo')
    expect(val?.name).toBe('新名字')
    expect(val?.enabled).toBe(false)
  })

  test('密钥按 val 隔离，值不出现在键名接口', () => {
    store.create({ id: 'a', name: 'A', trigger: 'http', code: 'x' })
    store.create({ id: 'b', name: 'B', trigger: 'http', code: 'x' })
    store.setSecret('a', 'TOKEN', 'secret-value')

    expect(store.secretsOf('a')).toEqual({ TOKEN: 'secret-value' })
    expect(store.secretsOf('b')).toEqual({})
    expect(store.secretKeysOf('a')).toEqual(['TOKEN'])

    store.deleteSecret('a', 'TOKEN')
    expect(store.secretKeysOf('a')).toEqual([])
  })

  test('日志按条数裁剪', () => {
    const small = new ValStore(':memory:', { logRetention: 3 })
    small.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'x' })
    for (let i = 0; i < 10; i += 1) small.appendLog('demo', 1, 'info', `line-${i}`)
    const logs = small.recentLogs(50)
    expect(logs).toHaveLength(3)
    expect(logs[0]?.message).toBe('line-9')
    small.close()
  })

  test('删除清掉版本、日志与密钥', () => {
    store.create({ id: 'demo', name: 'Demo', trigger: 'http', code: 'x' })
    store.appendLog('demo', 1, 'info', 'hi')
    store.setSecret('demo', 'K', 'V')
    store.remove('demo')
    expect(store.get('demo')).toBeNull()
    expect(store.listRevisions('demo')).toHaveLength(0)
    expect(store.recentLogs()).toHaveLength(0)
    expect(store.secretKeysOf('demo')).toHaveLength(0)
  })
})
