import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { materialize, runOnce } from '../backend/runner.ts'

// 252 上首次 spawn Worker 要编译一次，单测默认 5s 太紧。
setDefaultTimeout(30_000)

const REQUEST = { url: 'http://local/v/demo', method: 'GET', headers: {}, body: '' }

describe('执行器', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oc-run-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const base = (entry: string) => ({ entry, dataDir: dir, valId: 'demo', valName: 'Demo', env: {} })

  test('http 型拿到 request 与 context，返回 Response', async () => {
    const entry = await materialize(dir, 'demo', 1, `
      export default async (request: Request, ctx: any) => {
        ctx.log('path', new URL(request.url).pathname)
        return Response.json({ ok: true, env: Object.keys(ctx.env) })
      }
    `)
    const result = await runOnce({ ...base(entry), request: REQUEST }, 'http', 20_000)
    expect(result.outcome?.status).toBe(200)
    expect(result.outcome?.body).toBe('{"ok":true,"env":[]}')
    expect(result.logs.map((l) => l.message)).toContain('path /v/demo')
  })

  test('ctx.sql 可用且数据持久到该 val 的库文件', async () => {
    const code = `
      export default async (request: Request, ctx: any) => {
        ctx.sql.run('CREATE TABLE IF NOT EXISTS t (v TEXT)')
        ctx.sql.run('INSERT INTO t (v) VALUES (?)', 'x')
        const row = ctx.sql.get('SELECT COUNT(*) AS n FROM t')
        return Response.json({ n: row.n })
      }
    `
    const entry = await materialize(dir, 'demo', 1, code)
    const first = await runOnce(base(entry), 'http', 20_000)
    expect(first.outcome?.body).toBe('{"n":1}')
    const second = await runOnce(base(entry), 'http', 20_000)
    expect(second.outcome?.body).toBe('{"n":2}')
  })

  test('密钥注入到 ctx.env', async () => {
    const entry = await materialize(dir, 'demo', 1, `
      export default async (request: Request, ctx: any) => Response.json({ token: ctx.env.TOKEN })
    `)
    const result = await runOnce({ ...base(entry), env: { TOKEN: 'abc' } }, 'http', 20_000)
    expect(result.outcome?.body).toBe('{"token":"abc"}')
  })

  test('cron 型跑完返回 done，没有 Response', async () => {
    const entry = await materialize(dir, 'demo', 1, `
      export default async (ctx: any) => { ctx.log('beat') }
    `)
    const result = await runOnce(base(entry), 'cron', 20_000)
    expect(result.outcome).toBeNull()
    expect(result.logs.map((l) => l.message)).toContain('beat')
  })

  test('抛错回传到宿主', async () => {
    const entry = await materialize(dir, 'demo', 1, `export default async () => { throw new Error('kaboom') }`)
    await expect(runOnce(base(entry), 'http', 20_000)).rejects.toThrow(/kaboom/)
  })

  test('死循环被超时终止', async () => {
    const entry = await materialize(dir, 'demo', 1, `export default async () => { while (true) {} }`)
    await expect(runOnce(base(entry), 'http', 600)).rejects.toThrow(/超时/)
  }, 15000)
})
