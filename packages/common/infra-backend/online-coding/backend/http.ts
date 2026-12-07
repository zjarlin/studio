import type { OnlineCodingOptions, Val, ValTrigger } from '../shared/contract.ts'
import type { RunOutcome } from './index.ts'
import { parseSchedule } from './scheduler.ts'
import type { ValStore } from './store.ts'
import { studioHtml } from './studio-html.ts'

export interface HandlerContext {
  store: ValStore
  options: OnlineCodingOptions
  run: (valId: string, request?: Request) => Promise<RunOutcome>
  refreshSchedule: (valId: string) => void
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

const HTTP_TEMPLATE = `export default async function (request: Request, ctx: ValContext) {
  ctx.log('请求进来了', request.method)

  // 每个 val 自带一个 SQLite，直接写，无需建连
  ctx.sql.run('CREATE TABLE IF NOT EXISTS hits (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER)')
  ctx.sql.run('INSERT INTO hits (at) VALUES (?)', Date.now())
  const row = ctx.sql.get<{ count: number }>('SELECT COUNT(*) AS count FROM hits')

  return Response.json({
    hello: 'world',
    path: new URL(request.url).pathname,
    hits: row?.count ?? 0,
  })
}
`

const CRON_TEMPLATE = `export default async function (ctx: ValContext) {
  ctx.log('定时任务触发', new Date().toISOString())

  ctx.sql.run('CREATE TABLE IF NOT EXISTS beats (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER)')
  ctx.sql.run('INSERT INTO beats (at) VALUES (?)', Date.now())
  const row = ctx.sql.get<{ count: number }>('SELECT COUNT(*) AS count FROM beats')

  ctx.log('累计执行次数', row?.count ?? 0)
}
`

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function fail(code: string, message: string, status: number): Response {
  return json({ error: { code, message } }, status)
}

function withCors(response: Response, enabled: boolean): Response {
  if (!enabled) return response
  const headers = new Headers(response.headers)
  headers.set('access-control-allow-origin', '*')
  headers.set('access-control-allow-headers', 'content-type')
  headers.set('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
  return new Response(response.body, { status: response.status, headers })
}

async function readJson<T>(request: Request, maxBytes: number): Promise<T> {
  const text = await request.text()
  if (text.length > maxBytes) throw new Error(`请求体超过上限 ${maxBytes} 字节`)
  if (text === '') return {} as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

function parseTrigger(value: unknown): ValTrigger {
  return value === 'cron' ? 'cron' : 'http'
}

export function createHandler(context: HandlerContext): (request: Request) => Promise<Response> {
  const { store, options, run, refreshSchedule } = context
  const maxBodyBytes = options.maxBodyBytes ?? 4 * 1024 * 1024

  async function dispatch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method.toUpperCase()

    if (method === 'OPTIONS') return new Response(null, { status: 204 })

    // ── 编辑器 ────────────────────────────────────────────
    if (path === '/' || path === '/index.html') {
      return new Response(studioHtml(), { headers: { 'content-type': 'text/html; charset=utf-8' } })
    }

    if (path === '/api/health') {
      return json({ ok: true, vals: store.list().length })
    }

    // ── 集合 ──────────────────────────────────────────────
    if (path === '/api/vals' && method === 'GET') {
      return json(store.list())
    }

    if (path === '/api/vals' && method === 'POST') {
      const body = await readJson<{
        id?: string
        name?: string
        trigger?: string
        schedule?: string
        code?: string
      }>(request, maxBodyBytes)

      const id = (body.id ?? '').trim().toLowerCase()
      if (!ID_PATTERN.test(id)) {
        return fail('invalid_id', 'id 只能用小写字母、数字和短横线，且以字母或数字开头', 400)
      }
      if (store.get(id)) return fail('duplicate_id', `已存在：${id}`, 409)

      const trigger = parseTrigger(body.trigger)
      let schedule: string | null = null
      if (trigger === 'cron') {
        schedule = (body.schedule ?? '@hourly').trim()
        try {
          parseSchedule(schedule)
        } catch (error) {
          return fail('invalid_schedule', error instanceof Error ? error.message : String(error), 400)
        }
      }

      const code = body.code ?? (trigger === 'cron' ? CRON_TEMPLATE : HTTP_TEMPLATE)
      if (code.trim() === '') return fail('empty_code', '代码不能为空', 400)

      const created = store.create({
        id,
        name: (body.name ?? id).trim() || id,
        trigger,
        code,
        schedule,
      })
      refreshSchedule(id)
      const revision = store.activeRevision(id)
      return json({ ...created, code: revision?.code ?? '' }, 201)
    }

    // ── 单条 ──────────────────────────────────────────────
    const detail = /^\/api\/vals\/([^/]+)$/.exec(path)
    if (detail) {
      const id = decodeURIComponent(detail[1] as string)
      const val = store.get(id)
      if (!val) return fail('not_found', `没有这个 val：${id}`, 404)

      if (method === 'GET') {
        const revision = store.activeRevision(id)
        return json({ ...val, code: revision?.code ?? '' })
      }

      if (method === 'PUT') {
        const body = await readJson<{
          code?: string
          name?: string
          schedule?: string | null
          enabled?: boolean
        }>(request, maxBodyBytes)

        let next: Val = val

        if (typeof body.name === 'string' && body.name.trim() !== '' && body.name !== val.name) {
          store.rename(id, body.name.trim())
        }

        if (body.schedule !== undefined) {
          if (body.schedule === null || body.schedule.trim() === '') {
            store.setSchedule(id, null)
          } else {
            try {
              parseSchedule(body.schedule)
            } catch (error) {
              return fail('invalid_schedule', error instanceof Error ? error.message : String(error), 400)
            }
            store.setSchedule(id, body.schedule.trim())
          }
        }

        if (typeof body.enabled === 'boolean') store.setEnabled(id, body.enabled)

        if (typeof body.code === 'string') {
          if (body.code.trim() === '') return fail('empty_code', '代码不能为空', 400)
          store.saveRevision(id, body.code)
        }

        next = store.get(id) as Val
        refreshSchedule(id)
        const revision = store.activeRevision(id)
        return json({ ...next, code: revision?.code ?? '' })
      }

      if (method === 'DELETE') {
        store.remove(id)
        refreshSchedule(id)
        return json({ deleted: id })
      }
    }

    // ── 版本 ──────────────────────────────────────────────
    const revisions = /^\/api\/vals\/([^/]+)\/revisions$/.exec(path)
    if (revisions && method === 'GET') {
      const id = decodeURIComponent(revisions[1] as string)
      if (!store.get(id)) return fail('not_found', `没有这个 val：${id}`, 404)
      return json(store.listRevisions(id))
    }

    const rollback = /^\/api\/vals\/([^/]+)\/rollback$/.exec(path)
    if (rollback && method === 'POST') {
      const id = decodeURIComponent(rollback[1] as string)
      if (!store.get(id)) return fail('not_found', `没有这个 val：${id}`, 404)
      const body = await readJson<{ revision?: number }>(request, maxBodyBytes)
      if (typeof body.revision !== 'number') return fail('invalid_revision', '缺少 revision', 400)
      try {
        const revision = store.rollback(id, body.revision)
        refreshSchedule(id)
        return json({ revision })
      } catch (error) {
        return fail('rollback_failed', error instanceof Error ? error.message : String(error), 400)
      }
    }

    // ── 手动执行 ──────────────────────────────────────────
    const manual = /^\/api\/vals\/([^/]+)\/run$/.exec(path)
    if (manual && method === 'POST') {
      const id = decodeURIComponent(manual[1] as string)
      const val = store.get(id)
      if (!val) return fail('not_found', `没有这个 val：${id}`, 404)
      try {
        const outcome = await run(id)
        return json({ ok: true, status: outcome.status, body: outcome.body.slice(0, 100_000) })
      } catch (error) {
        return fail('run_failed', error instanceof Error ? error.message : String(error), 500)
      }
    }

    // ── 日志 ──────────────────────────────────────────────
    const valLogs = /^\/api\/vals\/([^/]+)\/logs$/.exec(path)
    if (valLogs && method === 'GET') {
      const id = decodeURIComponent(valLogs[1] as string)
      if (!store.get(id)) return fail('not_found', `没有这个 val：${id}`, 404)
      return json(store.recentLogs(limitOf(url, 100), id))
    }

    if (path === '/api/logs' && method === 'GET') {
      return json(store.recentLogs(limitOf(url, 200)))
    }

    // ── 密钥 ──────────────────────────────────────────────
    const secrets = /^\/api\/vals\/([^/]+)\/secrets$/.exec(path)
    if (secrets) {
      const id = decodeURIComponent(secrets[1] as string)
      if (!store.get(id)) return fail('not_found', `没有这个 val：${id}`, 404)

      if (method === 'GET') return json({ keys: store.secretKeysOf(id) })

      if (method === 'PUT') {
        const body = await readJson<{ key?: string; value?: string }>(request, maxBodyBytes)
        const key = (body.key ?? '').trim()
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
          return fail('invalid_key', '密钥名只能由字母、数字、下划线组成，且不以数字开头', 400)
        }
        if (typeof body.value !== 'string') return fail('invalid_value', '缺少 value', 400)
        store.setSecret(id, key, body.value)
        return json({ keys: store.secretKeysOf(id) })
      }
    }

    const secretItem = /^\/api\/vals\/([^/]+)\/secrets\/([^/]+)$/.exec(path)
    if (secretItem && method === 'DELETE') {
      const id = decodeURIComponent(secretItem[1] as string)
      const key = decodeURIComponent(secretItem[2] as string)
      if (!store.get(id)) return fail('not_found', `没有这个 val：${id}`, 404)
      store.deleteSecret(id, key)
      return json({ keys: store.secretKeysOf(id) })
    }

    // ── 公开调用：/v/:id ──────────────────────────────────
    const invoke = /^\/v\/([^/]+)\/?$/.exec(path)
    if (invoke) {
      const id = decodeURIComponent(invoke[1] as string)
      const val = store.get(id)
      if (!val) return fail('not_found', `没有这个 val：${id}`, 404)
      if (!val.enabled) return fail('disabled', `这个 val 已被停用：${id}`, 503)
      if (val.trigger !== 'http') {
        return fail('kind_mismatch', 'cron 型 val 没有公开 URL，请用 POST /api/vals/:id/run 手动触发', 400)
      }
      try {
        const outcome = await run(id, request)
        const headers = new Headers(outcome.headers)
        return new Response(outcome.body, { status: outcome.status, headers })
      } catch (error) {
        return fail('run_failed', error instanceof Error ? error.message : String(error), 500)
      }
    }

    return fail('not_found', `未知路由：${method} ${path}`, 404)
  }

  return async (request: Request): Promise<Response> => {
    try {
      return withCors(await dispatch(request), options.cors ?? false)
    } catch (error) {
      return withCors(fail('internal', error instanceof Error ? error.message : String(error), 500), options.cors ?? false)
    }
  }
}

function limitOf(url: URL, fallback: number): number {
  const raw = Number(url.searchParams.get('limit') ?? String(fallback))
  if (!Number.isFinite(raw)) return fallback
  return Math.min(Math.max(Math.trunc(raw), 1), 2000)
}
