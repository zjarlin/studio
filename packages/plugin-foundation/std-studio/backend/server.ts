import { openDatabase, openSqlite, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Context } from '@deepseek-ai/cordis'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { legacyStudioDataDirs, studioDataDir } from './data-dir.ts'
import { Accounts, type Login } from './service/accounts.ts'
import { systemServices } from './system/index.ts'
import { Audit } from './system/audit.ts'
import { CacheJobStore } from './system/job-store.ts'
import { JobRuntime } from '@zjarlin/system-job/backend'
import { createRuntimeCrudHttpHandler, openRuntimeCrud, seedRuntimeRegistry } from './runtime-crud.ts'
import { manifestOperationName, operationHintOf } from './system/operation-hint.ts'
import { z } from 'zod'
import { ArtifactRepository } from './service/artifact-repository.ts'
import { ExternalMarket } from './service/external-market.ts'
import { PluginRoutes, pluginMethodStatus, scopedPrincipal } from './service/routes.ts'
import { AgentController } from './agent/controller.ts'
import { PagePromptStore } from './agent/page-prompts.ts'
import { PiConfigStore } from './agent/pi-config.ts'
import { ShellPiRuntime } from './agent/pi-runtime.ts'
import { createCodexAgentConfigLoader } from './agent/codex-config.ts'
import { AgentToolStore, PiAgentChatEngine } from '@zjarlin/system-agent/backend/pi-agent-core'
import { UserSettingsStore } from './service/user-settings.ts'
import { createDatabaseTransfer } from '@zjarlin/database-transfer'

// 应用数据目录按平台解析：Linux 走 XDG，macOS 走 Application Support，Windows 走 LOCALAPPDATA。
// 容器内由 Compose 把宿主机数据目录挂到同一路径。
const appDataDir = studioDataDir()
const env = z.object({
  ADMIN_PASSWORD: z.preprocess(value => value === '' ? undefined : value, z.string().min(8).optional()),
  STD_DATABASE_URL: z.string().default(`sqlite:${path.join(appDataDir, 'studio.sqlite')}`),
  // 图元工坊素材库（独立 SQLite，只读）。缺省与底座库同目录；文件不存在时插件退化为空素材库。
  STD_RESOURCE_DATABASE: z.string().default(path.join(appDataDir, 'scada-resource.sqlite')),
  SAFE_MODE: z.enum(['0','1']).optional(),
  STD_RUNTIME_MODE: z.enum(['runtime']).optional(),
  STD_ANONYMOUS_TENANT: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).default('default'),
  STD_PAGE_AGENT_MODEL: z.preprocess(value => value === '' ? undefined : value, z.string().trim().min(1).max(255).optional()),
  STD_PUBLIC_ORIGINS: z.string().default(''),
  STD_OPERATION_LOG_TTL_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
}).parse(process.env)
// 插件（如桌面安装器）与子进程按同一份解析结果定位数据库。
process.env.STD_DATABASE_URL ??= env.STD_DATABASE_URL
process.env.STD_RESOURCE_DATABASE ??= env.STD_RESOURCE_DATABASE
const publicOrigins = env.STD_PUBLIC_ORIGINS.split(',').map(value => value.trim()).filter(Boolean).map(value => {
  const origin = new URL(value).origin
  if (origin !== value.replace(/\/$/, '')) throw new Error(`STD_PUBLIC_ORIGINS 只接受完整来源，不接受路径：${value}`)
  return origin
})
// 底座自身版本：version 读本包 package.json，commit/时间由镜像构建（STD_BUILD_*）或本地 git 注入。
// 与前端构建期注入值同源，两处不一致即说明前后端没有一起更新（见设置中心「关于」）。
const baseVersion = (() => {
  try {
    return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
})()
const runtimeMode = env.STD_RUNTIME_MODE === 'runtime'
const baseAbout = {
  version: baseVersion,
  commit: process.env.STD_BUILD_COMMIT ?? '',
  buildTime: process.env.STD_BUILD_TIME ?? '',
  ...(runtimeMode ? { packageType: 'runtime' } : {}),
}
const root = new Context()
mkdirSync(appDataDir, { recursive: true, mode: 0o700 })
// 旧布局（工作目录 data/ 或旧版统一使用的 ~/.local/share/std-studio）的文件复制到当前平台数据目录；目标已存在或源即目标时不覆盖。
function migrateLegacyDataFile(name: string, target: string) {
  const destination = path.resolve(target)
  if (existsSync(destination)) return undefined
  const candidates = [
    path.resolve('data', name),
    ...legacyStudioDataDirs().map(dir => path.resolve(dir, name)),
  ]
  const legacy = candidates.find(candidate => candidate !== destination && existsSync(candidate) && statSync(candidate).isFile())
  if (!legacy) return undefined
  mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 })
  copyFileSync(legacy, destination)
  return legacy
}
if (env.STD_DATABASE_URL.startsWith('sqlite:')) {
  const target = path.resolve(env.STD_DATABASE_URL.slice('sqlite:'.length))
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
  const migrated = migrateLegacyDataFile('studio.sqlite', target)
  if (migrated) {
    console.warn(`已把旧库 ${migrated} 复制到 ${target}；确认启动正常后可删除旧文件。`)
  }
  for (const suffix of ['-wal', '-shm']) {
    migrateLegacyDataFile(`studio.sqlite${suffix}`, `${target}${suffix}`)
  }
}
const migratedResource = migrateLegacyDataFile('scada-resource.sqlite', env.STD_RESOURCE_DATABASE)
if (migratedResource) {
  console.warn(`已把旧素材库 ${migratedResource} 复制到 ${path.resolve(env.STD_RESOURCE_DATABASE)}。`)
}
const db = await openDatabase(env.STD_DATABASE_URL, { postgresDriver, bunSqliteDriver })
const databaseTransfer = createDatabaseTransfer(db)
const repository = new ArtifactRepository(db)
const audit = new Audit(db, { ttlMs: env.STD_OPERATION_LOG_TTL_DAYS * 86_400_000 })
await audit.init()
const jobStore = new CacheJobStore(db)
await jobStore.init()
const jobLifecycleLabels: Record<string, string> = {
  created: '已创建',
  started: '开始执行',
  succeeded: '执行完成',
  failed: '执行失败',
  cancelled: '已取消',
}
const jobs = new JobRuntime(jobStore, {
  onLifecycle: ({ event, job }) => {
    // 开始事件在快照里已经可见；操作日志只留创建与终态，避免一条任务刷五行。
    if (event === 'started') return
    void audit.recordOperation(job.owner, { tenant: job.tenant, user: job.user }, {
      action: `${job.title}：${jobLifecycleLabels[event] ?? event}`,
      target: job.id,
      bizId: job.id,
      result: event === 'failed' ? 'failure' : 'success',
      detail: {
        event,
        percent: job.percent,
        stage: job.stage,
        ...(job.error === undefined ? {} : { error: job.error }),
      },
    }).catch((error) => console.warn('任务操作日志写入失败', error))
  },
})
const system = systemServices(db, audit)
const accounts = new Accounts(db,env.ADMIN_PASSWORD,system)
const routes = new PluginRoutes()
const pagePrompts = new PagePromptStore(db)
await pagePrompts.init()
const agentTools = new AgentToolStore()
const piConfig = new PiConfigStore(db)
await piConfig.init()
const codexConfig = createCodexAgentConfigLoader({
  model: env.STD_PAGE_AGENT_MODEL,
})
const piChat = new PiAgentChatEngine(
  new ShellPiRuntime(
    tenant => piConfig.load(tenant),
    {
      loadCodexConfig: codexConfig,
      defaultModel: env.STD_PAGE_AGENT_MODEL,
    },
  ),
  () => agentTools.list(),
  (pageKey, context) => pagePrompts.get(context.tenantId ?? '', pageKey),
)
const agentController = new AgentController(pagePrompts, piConfig, piChat, codexConfig)
const userSettings = new UserSettingsStore(db)
await userSettings.init()
await root.plugin({ name: 'agent-tools', apply(ctx) {
  ctx.provide('std:agent-tools', agentTools)
} })
await root.plugin({ name: 'database', apply(ctx) {
  ctx.provide('std:db', { query: db.query, transaction: db.transaction, transfer: databaseTransfer })
} })
// 插件独立库（图元工坊素材库）：按插件标识提供，只有 std-plugin-scada 使用；文件不存在时返回 undefined。
const resourceDb = await openSqlite(env.STD_RESOURCE_DATABASE).catch(() => undefined)
const pluginDatabases = new Map<string, HostDatabase>()
if (resourceDb) pluginDatabases.set('std-plugin-scada', resourceDb)
await root.plugin({ name: 'plugin-db', apply(ctx) {
  ctx.provide('std:plugin-db', { database: (id: string) => pluginDatabases.get(id) })
} })
await root.plugin({ name: 'http', apply(ctx) {
  ctx.provide('std:http', { register: (path:string,handler:Parameters<PluginRoutes['register']>[1]) => routes.register(path,handler) })
} })
await root.plugin({ name: 'operation-log', apply(ctx) {
  ctx.provide('std:operation-log', {
    registerSource: (owner:string, source:{title?:string;icon?:string;order?:number}) => audit.registerSource(owner,source),
    record: (owner:string, principal:Login['principal'], entry:Parameters<Audit['recordOperation']>[2], request?:Request) =>
      audit.recordOperation(owner,principal,entry,request),
  })
} })
await root.plugin({ name: 'jobs', apply(ctx) {
  ctx.provide('std:jobs', jobs)
} })
const market = new ExternalMarket(root, repository, env.SAFE_MODE === '1',routes)
await market.start()
// 操作日志 tab 的标题以插件制品名为准，插件自己注册的标题只作兜底。
audit.setSourceTitleResolver(id => market.list(true).find(item => item.id === id)?.name)
const management = await root.plugin(system.plugin)
if (management.state !== 2) { throw Error('系统管理服务启动失败，请检查数据表权限及插件路由冲突') }
await seedRuntimeRegistry(db)
const runtimeCrudHost = await openRuntimeCrud(root, env.STD_DATABASE_URL)
routes.register('/runtime-crud/*', createRuntimeCrudHttpHandler({
  runtime: runtimeCrudHost.runtime,
  permissionsOf: role => system.rolePermissions.list(role),
  registeredCodes: async () => (await db.query<{ code: string }>('SELECT code FROM runtime_resource')).map(row => row.code),
}), undefined, undefined, 'runtime-crud')
await root.plugin({ name: 'runtime-crud', apply(ctx) {
  ctx.provide('std:runtime-crud', runtimeCrudHost.runtime)
} })
const sessions = new Map<string, Login & {expiry:number;visitTenant?:string}>()
const anonymousPrincipal: Login['principal'] = Object.freeze({
  tenant: env.STD_ANONYMOUS_TENANT,
  user: 'admin',
  role: 'admin',
})
const runtimeAnonymousAllowed = !runtimeMode
const attempts = new Map<string, number>()
setInterval(() => {
  attempts.clear()
  for (const [key, {expiry}] of sessions) {
    if (expiry <= Date.now()) sessions.delete(key)
  }
}, 60000)
const purgeAudit = setInterval(() => {
  void audit.purgeExpired().catch(() => console.error('审计日志过期清理失败，请检查数据库状态'))
}, 10 * 60_000)
const purgeJobs = setInterval(() => {
  void jobStore.purge().catch(() => console.error('任务过期清理失败，请检查数据库状态'))
}, 10 * 60_000)
const js = (body: BodyInit, cors = false) => new Response(body, { headers: {
  'Content-Type':'text/javascript', 'Cache-Control':'no-store',
  ...(cors ? { 'Access-Control-Allow-Origin': '*' } : {}),
} })
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: {'Cache-Control':'no-store'} })
const sessionPayload = async (principal: Login['principal'], homeTenant = principal.tenant, anonymous = false) => ({
  ...principal,
  homeTenant,
  anonymous,
  // 权限码随会话下发：getSessionState() 是同步的，不能再异步查库。
  // admin（含匿名超管）恒为通配，其余角色取角色-权限码授权表。
  permissions: principal.role === 'admin' ? ['*:*:*'] : await system.rolePermissions.list(principal.role),
})
const require = createRequire(import.meta.url)
const vueRoot = path.dirname(require.resolve('vue/package.json'))
// 构建产物固定在包目录 dist/ 下；按模块位置解析，不依赖启动时的工作目录（容器里 cwd 是仓库根）。
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
// 已构建的生产运行期带 __VUE_PROD_DEVTOOLS__ 探针；未构建的开发环境回落到官方包。
const builtVue = path.join(distDir, 'vue.js')
const vueRuntime = existsSync(builtVue) ? builtVue : path.join(vueRoot, 'dist/vue.runtime.esm-browser.prod.js')
// 包管理器可能把依赖放在隔离目录；浏览器模块必须按实际解析结果定位，不能硬编码顶层 node_modules。
const files = new Map([
  ['/cordis.js', fileURLToPath(import.meta.resolve('@deepseek-ai/cordis'))],
  ['/cosmokit.js', fileURLToPath(import.meta.resolve('@deepseek-ai/cosmokit'))],
  ['/vue.js', vueRuntime],
  ['/cordis-ext-resolver.js', path.join(distDir, 'cordis-ext-resolver.js')],
])

import { archiveLimit } from './model/artifact.ts'
import { encodeDynamicResponse, encodeImmutable, immutableHeaders } from './static-body.ts'
const server = Bun.serve({ port: Number(process.env.STD_HTTP_PORT ?? 3000), maxRequestBodySize: archiveLimit, idleTimeout: 120,
  async fetch(req, socket): Promise<Response> {
    const url = new URL(req.url)
    const path = url.pathname
    const post = req.method === 'POST'
    const status = pluginMethodStatus(req.method, path, req.headers.get('origin'), [url.origin, ...publicOrigins])
    if (status) return json(status===405?'方法不支持':'来源错误',status)
    if (path === '/health') return json({ok:true})
    if (path === '/api/about') return json(baseAbout)
    if (path === '/') return new Response(Bun.file(`${distDir}/index.html`), {headers:{'X-Frame-Options':'DENY','Cache-Control':'no-cache'}})
    if (runtimeMode && path.startsWith('/api/market') && req.method !== 'GET') {
      return json('运行包不提供插件市场管理接口', 403)
    }
    if (/^\/assets\/[\w.-]+\.(js|css|woff2|svg)$/.test(path)) {
      const asset = Bun.file(`${distDir}${path}`)
      if (!await asset.exists()) { return json('资源不存在',404) }
      const bytes = new Uint8Array(await asset.arrayBuffer())
      const encoded = await encodeImmutable(bytes, req.headers.get('accept-encoding'), path)
      return new Response(encoded.body, {headers: immutableHeaders({
        'Content-Type': asset.type || 'application/octet-stream',
      }, encoded.encoding)})
    }
    // 页面助手 3DGS：深度模型与 ONNX Runtime wasm 由前端 public 目录静态提供，
    // 只放行这两个目录，不能把 /assets 之外的任意文件暴露出去。
    if (/^\/(?:models|ort)\/[\w.-]+$/.test(path)) {
      const asset = Bun.file(`${distDir}${path}`)
      if (!await asset.exists()) { return json('资源不存在',404) }
      return new Response(asset,{headers:{'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}})
    }
    if (/^\/devtools\/(?:[\w.-]+\/)*[\w.-]+$/.test(path)) {
      const asset = Bun.file(`${distDir}${path}`)
      if (!await asset.exists()) { return json('资源不存在',404) }
      // 这里不能加 X-Frame-Options：DevTools 面板是宿主页内的同源 iframe。
      return new Response(asset,{headers:{'Cache-Control':'private, no-cache'}})
    }
    const file = files.get(path)
    if (file) return js(Bun.file(file), true)
    const sid = new Bun.CookieMap(req.headers.get('cookie') ?? '').get('studio') ?? ''
    const ip = socket.requestIP(req)?.address ?? 'unknown'
    let auditSource: string | undefined
    let auditRoute: string | undefined
    let auditAction: string | undefined
    async function record(kind:'login'|'logout'|'operation', principal:Login['principal']|undefined, status:number, action?: string) {
      try {
        await system.audit.record(kind,req,ip,principal,status,kind === 'operation' ? {
          ...(auditSource ? { source: auditSource } : {}),
          ...(auditRoute ? { route: auditRoute } : {}),
          ...((action ?? auditAction) ? { action: action ?? auditAction } : {}),
        } : undefined)
      } catch {
        console.error('审计日志写入失败，请检查数据库状态和磁盘空间')
      }
    }
    if (post && path === '/api/login') {
      const count = attempts.get(ip) ?? 0
      if (count >= 10) return json('请稍后重试',429)
      attempts.set(ip,count+1)
      const login = await accounts.authenticate(req)
      await record('login',login?.principal,login ? 200 : 401)
      if (!login) return json('租户、账号或密码错误',401)
      attempts.delete(ip)
      sessions.delete(sid)
      const token = randomBytes(32).toString('hex')
      sessions.set(token,{...login,expiry:Date.now()+8*3600000})
      const response = json(await sessionPayload(login.principal))
      response.headers.set('Set-Cookie',`studio=${token}; HttpOnly; SameSite=Strict; Path=/${url.protocol==='https:'?'; Secure':''}`)
      return response
    }
    let session = sessions.get(sid)
    // 校验已有会话：过期或账号失效时丢弃该会话。
    if (session && (session.expiry <= Date.now() || !await accounts.valid(session))) {
      sessions.delete(sid)
      session = undefined
    }
    // 未登录（或会话失效）回退匿名 admin，可完整使用 SCADA，也可随时补登录切换为真实身份。
    const base = session?.principal ?? (runtimeAnonymousAllowed ? anonymousPrincipal : undefined)
    if (!base) return json('请登录', 401)
    const sessionBase: typeof base = base
    const principal = session?.visitTenant ? {...sessionBase,tenant:session.visitTenant} : sessionBase
    const admin = principal.role === 'admin'
    const operationLogRequested = path === '/api/operation-logs/sources' || path.startsWith('/api/operation-logs/')
    if (operationLogRequested) {
      if (req.method !== 'GET') return json('方法不支持',405)
      const permissions = admin ? ['*:*:*'] : await system.rolePermissions.list(principal.role)
      if (!permissions.includes('*:*:*') && !permissions.includes('system:operate-log:query')) {
        return json('没有操作日志查看权限',403)
      }
    }
    if (path === '/api/jobs' && req.method === 'GET') {
      const status = url.searchParams.get('status')?.trim() ?? ''
      const kind = url.searchParams.get('kind')?.trim() ?? ''
      const limit = Number(url.searchParams.get('limit') ?? 50)
      if (status && !['queued','running','succeeded','failed','cancelled'].includes(status)) return json('任务状态不合法', 400)
      return json({ list: await jobs.list(principal.tenant, {
        ...(status ? { status: status as never } : {}),
        ...(kind ? { kind } : {}),
        ...(Number.isFinite(limit) ? { limit } : {}),
      }) })
    }
    if (path === '/api/jobs/metrics' && req.method === 'GET') {
      return json(await jobs.metrics(principal.tenant))
    }
    if (path.startsWith('/api/jobs/') && req.method === 'GET' && path.endsWith('/stream')) {
      const id = decodeURIComponent(path.split('/')[3] ?? '')
      const initial = await jobs.get(principal.tenant, id)
      if (!initial) return json('任务不存在或已过期', 404)
      const terminal = (job: { status: string }) => ['succeeded','failed','cancelled'].includes(job.status)
      const encoder = new TextEncoder()
      let closed = false
      const stream = new ReadableStream({
        start(controller) {
          const send = (job: typeof initial) => {
            if (closed) return
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(job)}\n\n`))
            if (terminal(job)) {
              closed = true
              controller.close()
            }
          }
          send(initial)
          if (closed) return
          const unsubscribe = jobs.subscribe((job) => {
            if (job.tenant === principal.tenant && job.id === id) send(job)
          })
          const ping = setInterval(() => {
            if (!closed) controller.enqueue(encoder.encode(': ping\n\n'))
          }, 15_000)
          const close = () => {
            if (closed) return
            closed = true
            unsubscribe()
            clearInterval(ping)
            try { controller.close() } catch {}
          }
          req.signal.addEventListener('abort', close, { once: true })
        }
      })
      return new Response(stream, { headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      } })
    }
    const jobPath = /^\/api\/jobs\/([^/]+)(\/cancel)?$/.exec(path)
    if (jobPath) {
      const id = decodeURIComponent(jobPath[1]!)
      const cancel = jobPath[2] === '/cancel'
      if (cancel) {
        if (req.method !== 'POST') return json('方法不支持', 405)
        if (principal.role === 'viewer') return json('没有取消任务的权限', 403)
        const cancelled = await jobs.cancel(principal.tenant, id)
        return json({ cancelled }, cancelled ? 200 : 404)
      }
      if (req.method !== 'GET') return json('方法不支持', 405)
      const job = await jobs.get(principal.tenant, id)
      return job ? json(job) : json('任务不存在或已过期', 404)
    }
    if (path === '/api/operation-logs/sources') {
      return json({ list: await audit.listSources(principal.tenant) })
    }
    const operationLogPage = /^\/api\/operation-logs\/([A-Za-z0-9._-]+)\/page$/.exec(path)
    if (operationLogPage) {
      return audit.pageSource(operationLogPage[1]!, principal.tenant, url.searchParams)
    }
    if (path === '/api/session/tenants') {
      if (!admin) return json('仅管理员可切换租户',403)
      if (req.method !== 'GET') return json('方法不支持',405)
      const rows = await db.query<{id:string;name:string}>('SELECT id,name FROM studio_tenant WHERE status=1 ORDER BY id')
      return json(rows.map(row=>({id:row.id,name:row.name})))
    }
    if (post && path === '/api/session/tenant') {
      if (!admin) return json('仅管理员可切换租户',403)
      if (!session) return json('请登录',401)
      const parsed = z.object({tenant:z.string().trim().max(64)}).safeParse(await req.json().catch(()=>null))
      if (!parsed.success) return json('请指定租户',400)
      const tenant = parsed.data.tenant
      if (tenant === '') {
        delete session.visitTenant
      } else if (!/^[A-Za-z0-9_-]{1,64}$/.test(tenant)) {
        return json('租户标识无效',400)
      } else if (!await system.tenants.allowed(tenant)) {
        return json('租户不存在或已停用',404)
      } else {
        session.visitTenant = tenant
      }
      const effective = session.visitTenant ? {...sessionBase,tenant:session.visitTenant} : sessionBase
      await record('operation',effective,200)
      return json(await sessionPayload(effective,sessionBase.tenant))
    }
    if (post && path === '/api/logout') {
      sessions.delete(sid)
      await record('logout',principal,200)
      const response = json(true)
      response.headers.set('Set-Cookie','studio=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/')
      return response
    }
    const write = !['GET','HEAD'].includes(req.method)
    try {
      const result = await dispatch()
      if (write) {
        // 插件可在响应头里给出业务操作名；壳取走后不回传给浏览器。
        const hint = operationHintOf(result)
        await record('operation',principal,hint?.response.status ?? result.status,hint?.action)
        return hint?.response ?? result
      }
      return result
    } catch (error) {
      if (write) { await record('operation',principal,500) }
      throw error
    }
    async function dispatch() {
    if (req.method === 'GET' && path === '/api/session') return json(await sessionPayload(principal,principal.tenant,!session))
    if (path === '/api/settings') {
      if (req.method === 'GET') {
        return json(await userSettings.load(principal.tenant,principal.user))
      }
      if (req.method === 'PUT') {
        let value: unknown
        try { value = await req.json() } catch { return json('请求必须是 JSON',400) }
        try { await userSettings.save(principal.tenant,principal.user,value) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
        return json(true)
      }
      return json('方法不支持',405)
    }
    if (path.startsWith('/api/agent/')) {
      const response = await agentController.handle(req,path,{...principal,anonymous:!session})
      if (response) return response
    }
    if (path === '/api/views') {
      if (req.method === 'GET') return json(await system.views.list())
      if (!admin) return json('仅管理员可管理视图',403)
      if (req.method === 'PUT') {
        try { return json(await system.views.save(await req.json().catch(() => null))) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      if (req.method === 'DELETE') {
        try { return json(await system.views.remove(url.searchParams.get('viewId') ?? '')) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      return json('方法不支持',405)
    }
    if (path === '/api/role-permissions') {
      if (req.method === 'GET') {
        const role = url.searchParams.get('role') ?? principal.role
        if (!admin && role !== principal.role) return json('仅管理员可查看其他角色的权限码',403)
        try { return json({role, permissions: await system.rolePermissions.list(role)}) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      if (!admin) return json('仅管理员可配置角色权限码',403)
      if (req.method === 'PUT') {
        try { return json(await system.rolePermissions.save(await req.json().catch(() => null))) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      return json('方法不支持',405)
    }
    if (path === '/api/menu-catalog') {
      if (req.method === 'GET') return json(await system.menuCatalog.get('std-studio'))
      if (!admin) return json('仅管理员可同步菜单目录',403)
      if (req.method === 'PUT') {
        try { return json(await system.menuCatalog.save(await req.json().catch(() => null))) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      return json('方法不支持',405)
    }
    if (path === '/api/role-views') {
      if (req.method === 'GET') {
        const role = url.searchParams.get('role') ?? principal.role
        if (!admin && role !== principal.role) return json('仅管理员可查看其他角色的视图权限',403)
        try { return json({role, views: await system.views.roleViews(role)}) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      if (!admin) return json('仅管理员可配置角色视图权限',403)
      if (req.method === 'PUT') {
        try { return json(await system.views.saveRoleViews(await req.json().catch(() => null))) }
        catch (error) { return json(error instanceof Error ? error.message : String(error),400) }
      }
      return json('方法不支持',405)
    }
    if (path === '/api/accounts') return admin ? accounts.manage(req) : json({code:403,msg:'仅管理员可管理账号'},403)
    if (path === '/api/department-memberships') {
      return admin ? system.departments.manage(req) : json({code:403,msg:'仅管理员可管理直属部门'},403)
    }
    if (path === '/api/plugin-roles') {
      return admin ? system.pluginRoles.manage(req,market.operatorTargets()) : json({code:403,msg:'仅管理员可管理插件角色'},403)
    }
    if (runtimeMode && path.startsWith('/api/plugins/') && /(?:publish|release|delete|upload)/.test(path)) {
      return json('运行包不提供管理接口', 403)
    }
    if (path.startsWith('/api/plugins/')) {
      const relative = path.slice('/api/plugins'.length)
      const route = routes.match(relative)
      if (route) {
        auditSource = route.source ?? route.owner ?? 'shell'
        auditRoute = route.path ? `/api/plugins${route.path}` : undefined
        // 插件清单的 scopedActions 已经声明了人类可读操作名，未自定义响应头时优先用它。
        auditAction = manifestOperationName(route.actions, `${req.method} ${relative}`)
      }
      let effective = principal
      if (route?.owner && principal.role==='viewer' && await system.roles.enabled('operator')) {
        const grants = await system.pluginRoles.operators(principal.tenant,principal.user)
        effective = scopedPrincipal(principal,route,grants,`${req.method} ${relative}`)
      }
      if (effective.role === 'viewer' && write) { return json('当前账号只读',403) }
      if (route) {
        const response = await route.handler(req,effective)
        const headers = new Headers(response.headers)
        headers.set('Cache-Control','private, no-store')
        return encodeDynamicResponse(req, new Response(response.body,{status:response.status,headers}))
      }
      return json('资源不存在',404)
    }
    if (!admin && post) return json('仅管理员可管理插件',403)
    if (!post && path === '/api/market') {
      const status = market.status()
      if (runtimeMode) return json({ safe: true, online: false, retain: 3, plugins: market.list(admin).filter(item => item.active && item.enabled) })
      return json({ ...(admin ? status : {safe:status.safe,online:status.online}), retain:market.retainVersions(), plugins:market.list(admin) })
    }
    if (path === '/api/market/settings') {
      if (!admin) return json({code:403,msg:'仅管理员可配置市场设置'},403)
      if (req.method === 'GET') return json({retain:market.retainVersions()})
      if (req.method !== 'PUT') return json('方法不支持',405)
      let body: {retain?:unknown}
      try { body = await req.json() } catch { return json('市场设置必须是 JSON',400) }
      try {
        if (typeof body.retain !== 'number') return json('保留版本数必须是数字',400)
        await market.setRetain(body.retain)
      } catch (error) {
        return json(error instanceof Error ? error.message : String(error),400)
      }
      return json({retain:market.retainVersions()})
    }
    const versions = /^\/api\/market\/([a-z0-9-]+)\/versions$/.exec(path)
    if (!post && versions) {
      return admin ? json(await market.versions(versions[1]!)) : json('仅管理员可查看插件版本',403)
    }
    const module = /^\/modules\/([a-z0-9-]+)\/([a-f0-9]{64})(?:\.mjs|\/index\.mjs)$/.exec(path)
    const asset = /^\/modules\/([a-z0-9-]+)\/([a-f0-9]{64})\/assets\/([\w-]+\.\w+)$/.exec(path)
    const action = /^\/api\/market\/([a-z0-9-]+)\/(install|uninstall|disable|auto-update)$/.exec(path)
    try {
      if (!post && module) {
        const bytes = new TextEncoder().encode(await market.frontend(module[1]!, module[2]!))
        const encoded = await encodeImmutable(bytes, req.headers.get('accept-encoding'), `module:${module[1]}:${module[2]}`)
        return new Response(encoded.body, {headers: immutableHeaders({
          'Content-Type': 'text/javascript;charset=utf-8',
        }, encoded.encoding)})
      }
      if (!post && asset) {
        const name = asset[3]!
        const bytes = await market.asset(asset[1]!, asset[2]!, name)
        const encoded = await encodeImmutable(bytes, req.headers.get('accept-encoding'), `asset:${asset[1]}:${asset[2]}:${name}`)
        const type = name.endsWith('.wasm') ? 'application/wasm'
          : name.endsWith('.glb') ? 'model/gltf-binary'
          : Bun.file(name).type || 'application/octet-stream'
        return new Response(encoded.body, {headers: immutableHeaders({
          'Content-Type': type,
          'Content-Security-Policy': name.endsWith('.js')
            // 插件模块（本仓是 SCADA 的 LibreDWG DWG 解码器）在 Worker 内用 `Function(...)`
            // 构造 wasm 绑定胶水；缺 `'unsafe-eval'` 会被 CSP 拦下，DWG 转换直接报错。
            ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; connect-src 'self' data:"
            : "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        }, encoded.encoding)})
      }
      if (!post) return json('资源不存在',404)
      let options: { version?: string; sha256?: string } | undefined
      if (action?.[2] === 'install') {
        const raw = await req.text()
        if (raw.trim()) {
          try {
            const body = JSON.parse(raw) as { version?: unknown; sha256?: unknown }
            const version = body.version === undefined ? undefined : typeof body.version === 'string' ? body.version.trim() : null
            const sha256 = body.sha256 === undefined ? undefined : typeof body.sha256 === 'string' ? body.sha256.trim() : null
            if (version === null || sha256 === null || (version !== undefined && (!version || version.length > 80))
              || (sha256 !== undefined && !/^[a-f0-9]{64}$/.test(sha256))) {
              return json('版本参数格式不正确',400)
            }
            options = { version, sha256 }
          } catch {
            return json('版本参数必须是 JSON',400)
          }
        }
      }
      if (action?.[2] === 'auto-update') {
        const raw = await req.text()
        let enabled: boolean
        try {
          const body = JSON.parse(raw) as { enabled?: unknown }
          if (typeof body.enabled !== 'boolean') return json('自动更新参数格式不正确',400)
          enabled = body.enabled
        } catch {
          return json('自动更新参数必须是 JSON',400)
        }
        await market.setAutoUpdate(action[1]!, enabled)
        return json(true)
      }
      if (action) await market.change(action[1]!,action[2] as 'install'|'uninstall'|'disable',options)
      else if (path === '/api/check') await market.check()
      else if (path === '/api/upload') {
        const bytes = Buffer.from(await req.arrayBuffer())
        const expected = req.headers.get('x-artifact-sha256')
        if (expected && createHash('sha256').update(bytes).digest('hex') !== expected) return json('摘要不匹配',422)
        return json(await market.upload(bytes))
      }
      else return json('资源不存在',404)
      return json(true)
    } catch (error) {
      return json(String(error),409)
    }
    }
  },
  error(error) {
    console.error(error.message)
    return json('服务异常',500)
  },
})
process.once('SIGTERM',async () => {
  clearInterval(purgeAudit)
  clearInterval(purgeJobs)
  await server.stop(true)
  await market.stop()
  await management.dispose()
  await db.close()
  process.exit(0)
})
