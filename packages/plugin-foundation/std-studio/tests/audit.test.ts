import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Audit } from '../backend/system/audit.ts'

const actor = { tenant: 'default', user: 'operator_2' }
const ip = '127.0.0.1'
const request = (path: string) => new Request(`http://localhost/api/${path}?token=secret-query`, {
  method: 'POST', body: 'secret-body',
  headers: { 'user-agent': 'Firefox/123 secret-agent', 'authorization': 'Bearer secret-header' },
})

test('审计记录登录、登出、失败与操作，不信任请求中的账号或凭据', async () => {
  const url = process.env.STD_AUDIT_TEST_DATABASE_URL
  if (url && !/^\/studio_audit_test_\d+$/.test(new URL(url).pathname)) {
    throw Error('请使用独立的 studio_audit_test_<时间戳> 测试库')
  }
  const db = await openDatabase(url ?? 'sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const audit = new Audit(db)
    await audit.init()
    await audit.record('login', request('login'), ip, undefined, 401)
    await audit.record('login', request('login'), ip, actor, 200)
    await audit.record('logout', request('logout'), ip, actor, 200)
    await audit.record('login', request('login'), ip, { ...actor, tenant: 'b' }, 200)
    await audit.record('operation', request('accounts'), ip, actor, 201)
    await audit.record('operation', request('plugins/secret-path'), ip, actor, 403)
    await audit.record('operation', request('market/secret-id/install'), ip, { ...actor, tenant: 'b' }, 200)
    await audit.init()
    const logs = async (params = '') => (await audit.pageSource('login', actor.tenant, new URLSearchParams(params))).json()
    const { list, total } = await logs()
    expect(total).toBe(3)
    expect(list[0]).toMatchObject({ logType: 2, result: 0, username: actor.user, requestUrl: '/api/logout' })
    expect(list[1]).toMatchObject({ logType: 1, result: 0, userAgent: 'Firefox', userIp: ip })
    expect(list[2]).toMatchObject({ logType: 1, result: 1, username: null })
    expect(await logs('pageNo=2&pageSize=1')).toEqual({ list: [list[1]], total })
    expect((await logs('username=OPERATOR_')).total).toBe(2)
    expect((await logs('username__like=operator_2')).total).toBe(2)
    expect((await logs('username__like=other')).total).toBe(0)
    expect((await logs('username=%25')).total).toBe(0)
    expect((await audit.pageSource('login', actor.tenant, new URLSearchParams('pageNo=0'))).status).toBe(400)
    const operations = await (await audit.pageSource('shell', actor.tenant, new URLSearchParams())).json()
    expect(operations.total).toBe(2)
    // 操作内容是业务名称，不是接口地址；失败与否由 result 字段表达。
    expect(operations.list[0]).toMatchObject({ action: '执行插件操作', result: 1, requestUrl: '/api/plugins/*' })
    expect(operations.list[1]).toMatchObject({
      userId: actor.user, requestMethod: 'POST', requestUrl: '/api/accounts', action: '新增账号', type: '账号管理',
    })
    expect(operations.list.map(row => row.action).join(' ')).not.toContain('/api/')
    const records = await db.query('SELECT * FROM studio_audit')
    expect(JSON.stringify(records)).not.toContain('secret-')
  } finally {
    await db.close()
  }
})

test('操作日志按插件 tab 归类，TTL 到期后查询不可见并被物理清理', async () => {
  let now = 1_800_000_000_000
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const audit = new Audit(db, { now: () => now, ttlMs: 1_000 })
    await audit.init()
    audit.setSourceTitleResolver(id => id === 'std-plugin-scada' ? 'SCADA 画面工作台' : undefined)
    const dispose = audit.registerSource('std-plugin-scada', { icon: 'drafting', order: 100 })
    await audit.record('operation', request('plugins/scada'), ip, actor, 200, {
      source: 'std-plugin-scada', route: '/api/plugins/iot/scada-asset/*',
      action: '保存设备', target: 'device-1', bizId: 'dev-1', detail: { protocol: 'modbus' },
    })
    await audit.recordOperation('std-plugin-scada', actor, { action: '同步变量索引', target: 'device-1' })
    const tabs = await audit.listSources(actor.tenant)
    expect(tabs).toContainEqual({ id: 'std-plugin-scada', title: 'SCADA 画面工作台', icon: 'drafting', order: 100 })
    expect(tabs.some(tab => tab.id === 'login')).toBe(true)
    const page = await (await audit.pageSource('std-plugin-scada', actor.tenant, new URLSearchParams())).json()
    expect(page.total).toBe(2)
    expect(page.list[0]).toMatchObject({
      source: 'std-plugin-scada', action: '同步变量索引', target: 'device-1', expiresAt: now + 1_000,
    })
    expect(page.list[1]).toMatchObject({
      source: 'std-plugin-scada', action: '保存设备', target: 'device-1', bizId: 'dev-1', detail: { protocol: 'modbus' },
    })
    now += 1_001
    expect((await (await audit.pageSource('std-plugin-scada', actor.tenant, new URLSearchParams())).json()).total).toBe(0)
    expect(await db.query('SELECT * FROM studio_audit')).toHaveLength(0)
    dispose()
    expect((await audit.listSources(actor.tenant)).some(tab => tab.id === 'std-plugin-scada')).toBe(false)
  } finally {
    await db.close()
  }
})

test('旧 studio_audit 启动时补齐来源与过期列并保留历史记录', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    await db.query(`CREATE TABLE studio_audit (
      id INTEGER PRIMARY KEY, tenant TEXT NOT NULL, username TEXT, kind TEXT NOT NULL, status INTEGER NOT NULL,
      module_name TEXT NOT NULL, method TEXT NOT NULL, route TEXT NOT NULL, ip TEXT NOT NULL,
      client TEXT NOT NULL, trace_id TEXT NOT NULL, created_at BIGINT NOT NULL
    )`)
    const now = 1_800_000_000_000
    await db.query(`INSERT INTO studio_audit
      (tenant,username,kind,status,module_name,method,route,ip,client,trace_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, ['default', 'operator', 'operation', 200, '底座', 'PUT', '/api/views', ip, 'Chrome', 'trace', now])
    const audit = new Audit(db, { now: () => now + 10, ttlMs: 1_000 })
    await audit.init()
    const [row] = await db.query<any>('SELECT * FROM studio_audit')
    expect(row).toMatchObject({ source: 'shell', expires_at: now + 1_000, action: '', target: null })
    const page = await (await audit.pageSource('shell', 'default', new URLSearchParams())).json()
    expect(page.total).toBe(1)
  } finally {
    await db.close()
  }
})


test('插件 tab 标题取制品名，插件注册的标题只在宿主查不到时兜底', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const audit = new Audit(db)
    await audit.init()
    const dispose = audit.registerSource('std-plugin-example', { title: '插件自述标题', order: 30 })
    // 没有市场清单时用插件自述标题。
    expect((await audit.listSources('default')).find(tab => tab.id === 'std-plugin-example')?.title).toBe('插件自述标题')
    audit.setSourceTitleResolver(id => id === 'std-plugin-example' ? '示例插件工作台' : undefined)
    expect((await audit.listSources('default')).find(tab => tab.id === 'std-plugin-example')?.title).toBe('示例插件工作台')
    dispose()
    // 注册释放后，已写入日志的来源仍保留制品名。
    await audit.record('operation', request('plugins/example'), ip, actor, 200, { source: 'std-plugin-example' })
    expect((await audit.listSources(actor.tenant)).find(tab => tab.id === 'std-plugin-example')?.title).toBe('示例插件工作台')
  } finally {
    await db.close()
  }
})

test('插件写请求未标注操作名时使用中文兜底，不退回 URL', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const audit = new Audit(db)
    await audit.init()
    const put = new Request('http://localhost/api/plugins/iot/scada-asset/symbols', { method: 'PUT' })
    await audit.record('operation', put, ip, actor, 200, {
      source: 'std-plugin-scada', route: '/api/plugins/iot/scada-asset/*',
    })
    const page = await (await audit.pageSource('std-plugin-scada', actor.tenant, new URLSearchParams())).json()
    expect(page.list[0]).toMatchObject({
      action: '修改插件数据', type: '插件服务', requestUrl: '/api/plugins/iot/scada-asset/*', requestMethod: 'PUT',
    })
    expect(page.list[0].action).not.toContain('/api/')
  } finally {
    await db.close()
  }
})

test('历史上把接口地址写进操作内容的行，展示时改成业务名称', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const now = Date.now()
    const audit = new Audit(db, { now: () => now })
    await audit.init()
    await db.query(`INSERT INTO studio_audit
      (tenant,username,kind,source,status,module_name,method,route,action,ip,client,trace_id,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      'default', 'operator', 'operation', 'std-plugin-scada', 200, '插件服务', 'PUT',
      '/api/plugins/iot/scada-asset/*', 'PUT /api/plugins/iot/scada-asset/* 成功 (200)', ip, 'Chrome', 'trace', now, now + 60_000,
    ])
    const page = await (await audit.pageSource('std-plugin-scada', 'default', new URLSearchParams())).json()
    expect(page.list[0].action).toBe('修改插件数据')
    expect(page.list[0].action).not.toContain('/api/')
  } finally {
    await db.close()
  }
})
