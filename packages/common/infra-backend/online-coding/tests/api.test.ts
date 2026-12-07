import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOnlineCoding, type OnlineCoding } from '../backend/index.ts'

// 252 上首次 spawn Worker 要编译一次，单测默认 5s 太紧。
setDefaultTimeout(30_000)

const JSON_H = { 'content-type': 'application/json' }

describe('平台 API', () => {
  let dir: string
  let coding: OnlineCoding

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oc-api-'))
    coding = createOnlineCoding({ dbPath: ':memory:', dataDir: dir, timeoutMs: 5000 })
    await coding.restore()
  })

  afterEach(async () => {
    await coding.close()
    await rm(dir, { recursive: true, force: true })
  })

  const call = (path: string, init?: RequestInit) => coding.handle(new Request('http://local' + path, init))
  const create = (body: unknown) => call('/api/vals', { method: 'POST', headers: JSON_H, body: JSON.stringify(body) })
  const put = (id: string, body: unknown) =>
    call('/api/vals/' + id, { method: 'PUT', headers: JSON_H, body: JSON.stringify(body) })

  test('新建 http 型带默认模板，可直接调用', async () => {
    const res = await create({ id: 'hello', trigger: 'http' })
    expect(res.status).toBe(201)
    const created = (await res.json()) as { code: string }
    expect(created.code).toContain('export default')

    const invoked = await call('/v/hello')
    expect(invoked.status).toBe(200)
    const body = (await invoked.json()) as { hello: string; hits: number }
    expect(body.hello).toBe('world')
    expect(body.hits).toBe(1)
  })

  test('新建 cron 型不需要 URL，调度非法会被拒', async () => {
    const bad = await create({ id: 'beat', trigger: 'cron', schedule: 'nope' })
    expect(bad.status).toBe(400)

    const ok = await create({ id: 'beat', trigger: 'cron', schedule: '@every 30' })
    expect(ok.status).toBe(201)

    const viaUrl = await call('/v/beat')
    expect(viaUrl.status).toBe(400)
  })

  test('保存即发布新版本', async () => {
    await create({ id: 'hello', trigger: 'http' })
    const res = await put('hello', { code: 'export default () => new Response("v2")' })
    expect(((await res.json()) as { revision: number }).revision).toBe(2)

    const invoked = await call('/v/hello')
    expect(await invoked.text()).toBe('v2')
  })

  test('回滚重新发布旧版本', async () => {
    await create({ id: 'hello', trigger: 'http', code: 'export default () => new Response("v1")' })
    await put('hello', { code: 'export default () => new Response("v2")' })
    const res = await call('/api/vals/hello/rollback', {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ revision: 1 }),
    })
    expect(((await res.json()) as { revision: number }).revision).toBe(3)
    expect(await (await call('/v/hello')).text()).toBe('v1')
  })

  test('停用后公开 URL 返回 503', async () => {
    await create({ id: 'hello', trigger: 'http' })
    await put('hello', { enabled: false })
    expect((await call('/v/hello')).status).toBe(503)
  })

  test('手动运行 cron 型并落日志', async () => {
    await create({ id: 'beat', trigger: 'cron', schedule: '@hourly', code: 'export default async (ctx) => { ctx.log("tick") }' })
    const res = await call('/api/vals/beat/run', { method: 'POST' })
    expect(res.status).toBe(200)

    const logs = (await (await call('/api/vals/beat/logs')).json()) as Array<{ message: string }>
    expect(logs.some((l) => l.message === 'tick')).toBe(true)
  })

  test('密钥只回键名，代码里能读到值', async () => {
    await create({ id: 'hello', trigger: 'http', code: 'export default async (request, ctx) => Response.json({ t: ctx.env.TOKEN })' })
    await call('/api/vals/hello/secrets', {
      method: 'PUT',
      headers: JSON_H,
      body: JSON.stringify({ key: 'TOKEN', value: 's3cret' }),
    })

    const listed = (await (await call('/api/vals/hello/secrets')).json()) as { keys: string[] }
    expect(listed.keys).toEqual(['TOKEN'])
    expect(JSON.stringify(listed)).not.toContain('s3cret')

    const body = (await (await call('/v/hello')).json()) as { t: string }
    expect(body.t).toBe('s3cret')
  })

  test('删除后一切归零', async () => {
    await create({ id: 'hello', trigger: 'http' })
    expect((await call('/api/vals/hello', { method: 'DELETE' })).status).toBe(200)
    expect((await call('/v/hello')).status).toBe(404)
    expect((await call('/api/vals/hello/revisions')).status).toBe(404)
  })

  test('非法 id 与重复 id', async () => {
    expect((await create({ id: 'Bad_ID' })).status).toBe(400)
    await create({ id: 'demo' })
    expect((await create({ id: 'demo' })).status).toBe(409)
  })

  test('编辑器页可访问', async () => {
    const res = await call('/')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('online-coding')
  })
})
