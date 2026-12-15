import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { SystemConfig, SystemRole, SystemUser, SystemUserRole, grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  GRM_DB,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type Db as DbService,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import {
  ApiController,
  NOT_HANDLED,
  ROUTE_CONTEXT,
  routeAppsOf,
  runInCall,
  withCallFrame,
} from '@zjarlin/platform-http/backend'
import { isPlatformError, type HttpContext, type LoginPrincipal } from '@zjarlin/platform-http-contract/shared'
import { CONFIG_CENTER_PATH, DATABASE_CONNECTION_PATH, type ConfigCenterEntry } from '../shared/index.ts'
import { Env, applyConfigCenterRuntime } from '../shared/environment/config.ts'
import { ConfigCatalogController } from '../backend/infra-config/catalog-controller.ts'
import { ConfigCatalogService } from '../backend/infra-config/catalog-service.ts'
import { DatabaseConfigCenter } from '../backend/infra-config/service.ts'
import { DATABASE_DEPLOYMENT, readOverride, type DatabaseDeployment } from '../backend/connection/deployment.ts'
import { ConnectionSettingsService } from '../backend/connection/connection-settings-service.ts'
import { DatabaseConnectionController } from '../backend/connection/database-connection-controller.ts'
import { databaseConnectionHttpPlugin } from '../backend/connection/route.ts'

/**
 * 真 sql.js 连接 + 真 ts-grm 的夹具。
 *
 * ## 为什么必须是真库
 *
 * 本包唯一有业务分量的判断是「再查一次库」（`ConnectionSettingsService.authorize()`
 * 的第三道闸门）。用记录式假连接断言 SQL 文本，换一次端口签名就整段失效；断言
 * **行为**（角色被撤 / 账号被停 / 租户被挪之后旧令牌不能再改实例配置）才是那道闸门
 * 真正的判据，也才守得住「管理员被降级后，直到令牌过期前还能改数据库地址」这类越权。
 *
 * ## 只建授权与配置目录用到的表和列
 *
 * `system_users`（`tenantId` / `status`）、`system_role`（`code`）、`system_user_role`
 * （边表，复合主键 → 建不出模型，服务走 `selects()`）。列集合是**显式投影**的产物 ——
 * 一旦有人让服务读整行，这里立刻 `no such column`，而不是「测试也一起改成 SELECT *」。
 *
 * ## 装配与装配层同形
 *
 * `root.plugin(Db, …)` + `registerModels()` + `ready()` + `root.plugin(InversifyBackend)`
 * + `bindInstance(GRM_DB, db)`：`ConnectionSettingsService` 是 `@Single()` 且
 * `@inject(GRM_DB)`，所以用例必须走容器，不能 `new`。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  grmModelOf(SystemConfig),
  grmModelOf(SystemUser),
  grmModelOf(SystemRole),
  grmModelOf(SystemUserRole),
]

const SCHEMA = `
CREATE TABLE infra_config (id INTEGER PRIMARY KEY, category TEXT, config_key TEXT, value TEXT, visible INTEGER, deletable INTEGER, remark TEXT);
CREATE TABLE system_users (id INTEGER PRIMARY KEY, tenant_id TEXT, status INTEGER);
CREATE TABLE system_role (id INTEGER PRIMARY KEY, code TEXT);
CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id));
`

/** 宿主租户；刻意取 19 位值，守住授权比较不能经过 `Number()` 舍入。 */
const OWNER = '9223372036854775807'
/**
 * 管理员编号。
 *
 * 刻意用**小整数**：19 位雪花编号在 `Number()` 那次转换里就已经丢位了，
 * 拿它做夹具会让失败原因变成「期望值本身不是精确的」。服务把编号按**字符串**
 * 绑进条件这条事实由实现保证，不由这条用例兜。
 */
const ADMIN_ID = 1

interface Fixture {
  readonly root: Context
  readonly db: DbService
  dispose(): Promise<void>
}

const opened: Fixture[] = []
const directories: string[] = []

afterEach(async () => {
  while (opened.length > 0) await opened.pop()?.dispose()
  while (directories.length > 0) {
    const directory = directories.pop()
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  }
})

async function openFixture(): Promise<Fixture> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('database-connection-tests', models)
  await db.ready()
  // 建表语句**逐条**执行：sql.js 的 `prepare()` 只跑串里的第一条，其余静默丢弃。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  const fixture: Fixture = { root, db, dispose: async () => { await fiber.dispose() } }
  opened.push(fixture)
  return fixture
}

/** 在一个临时目录里给一个**不存在**的覆盖文件路径。 */
async function temporaryFile(name = 'database-connection.json'): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'database-connection-'))
  directories.push(directory)
  return join(directory, name)
}

/** 部署事实的默认值；`verify` 默认成功（只验 `save()` 的落盘与状态，不验连通性）。 */
function deploymentAt(
  file: string,
  startup: DatabaseDeployment['startup'] = null,
  verify: DatabaseDeployment['verify'] = async () => {},
): DatabaseDeployment {
  return {
    file,
    ownerTenant: OWNER,
    view: { dialect: 'sqlite', target: 'deployment.sqlite' },
    startup,
    verify,
  }
}

async function seedAccount(
  db: DbService,
  account: {
    readonly id: number
    readonly tenantId: string
    readonly status: number
    readonly roles: readonly (readonly [number, string])[]
  },
): Promise<void> {
  await db.connection().query('INSERT INTO system_users (id, tenant_id, status) VALUES (?, ?, ?)', [
    account.id,
    account.tenantId,
    account.status,
  ])
  for (const [roleId, code] of account.roles) {
    await db.connection().query('INSERT INTO system_role (id, code) VALUES (?, ?)', [roleId, code])
    await db.connection().query('INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [
      account.id,
      roleId,
    ])
  }
}

/** 令牌里的主体：默认是宿主租户的超管。 */
function principalOf(overrides: Partial<LoginPrincipal> = {}): LoginPrincipal {
  return {
    userId: ADMIN_ID,
    userType: 2,
    tenantId: OWNER,
    permissions: ['*:*'],
    roles: ['super_admin'],
    ...overrides,
  }
}

function callOf(routes: ReturnType<typeof databaseConnectionHttpPlugin>, path: string = DATABASE_CONNECTION_PATH) {
  return async (method: string, context: HttpContext): Promise<unknown | typeof NOT_HANDLED> => {
    const request = new Request('http://localhost' + path, { method })
    // 官方 Elysia 插件从 `Request` 上的符号取登录态，与宿主组合根同一条通道。
    ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
    // `authorize()` 从流程上下文现取登录态；宿主组合根在分发前建帧，直接调插件时
    // 这一层要照同一条通道补上，否则服务恒判「没有主体」→ 401。
    const response = await withCallFrame(
      { context, routeKey: path, method, path },
      () => routes.handle(request),
    )
    const text = await response.text()
    const contentType = response.headers.get('content-type') ?? ''
    // 路由未命中（含方法不对）是 Elysia 原生纯文本 404，交回 `NOT_HANDLED`。
    if (response.status === 404 && !contentType.includes('json') && text.trim() === 'NOT_FOUND') {
      return NOT_HANDLED
    }
    if (response.status >= 400) {
      const payload = text.length === 0 ? undefined : JSON.parse(text) as {
        readonly kind?: string
        readonly message?: string
        readonly msg?: string
      }
      const message = payload?.message ?? payload?.msg ?? `HTTP ${response.status}`
      throw Object.assign(new Error(message), { kind: payload?.kind, status: response.status })
    }
    return text.length === 0 ? null : JSON.parse(text)
  }
}

test('配置目录：仅宿主超管可见，空库显示内置值，移除覆盖后恢复启动基底', async () => {
  const { root, db } = await openFixture()
  const controller = root.di.get(ConfigCatalogController)
  expect(routeAppsOf([controller])).toHaveLength(0)
  root.di.bindInstance(DATABASE_DEPLOYMENT, deploymentAt(await temporaryFile()))
  const routes = controller.routeApp
  if (!routes) {
    throw new Error('缺少配置目录路由')
  }
  expect(routeAppsOf([controller])).toEqual([routes])
  const call = callOf(routes, CONFIG_CENTER_PATH)
  await seedAccount(db, { id: ADMIN_ID, tenantId: OWNER, status: 1, roles: [[1, 'super_admin']] })
  const env = new Env({ LOG_LEVEL: 'info', PORT: 8080, DATABASE_URL: 'private-db',
    VITE_APP_TITLE: 'Example', UNRELATED_PROCESS_VALUE: 'private-process' })
  const catalog = root.di.get(ConfigCatalogService)
  catalog.captureDefaults(env)
  await expect(call('GET', {})).rejects.toThrow('未登录')
  await expect(call('GET', { principal: principalOf({ roles: [] }) })).rejects.toThrow('宿主租户')
  await expect(call('GET', { principal: principalOf(), visitTenantId: '2' })).rejects.toThrow('宿主租户')
  const list = async () => await call('GET', { principal: principalOf() }) as ConfigCenterEntry[]
  const defaults = await list()
  expect(defaults.find(row => row.key === 'LOG_LEVEL')).toMatchObject({ builtin: true, value: 'info',
    readOnly: false, deletable: false, options: ['debug', 'info', 'warn', 'error'] })
  expect(defaults.find(row => row.key === 'PORT')).toMatchObject({ readOnly: true, value: '8080' })
  expect(defaults.find(row => row.key === 'DATABASE_URL')).toMatchObject({ masked: true, value: '' })
  expect(defaults.find(row => row.key === 'VITE_APP_TITLE')).toMatchObject({ readOnly: true, value: 'Example' })
  expect(JSON.stringify(defaults)).not.toMatch(/private-|UNRELATED_PROCESS_VALUE/)
  await db.connection().query(`INSERT INTO infra_config VALUES
    (1, 'env', 'LOG_LEVEL', 'debug', 0, 1, NULL),
    (2, 'env', 'LOG_LEVEL', 'warn', 1, 1, '日志'),
    (3, 'env', 'LOG_LEVEL', 'error', 1, 1, NULL),
    (4, 'env', 'CUSTOM_FLAG', '', 1, 1, NULL),
    (5, 'env', 'CUSTOM_SECRET', 'private-secret', 1, 1, NULL),
    (6, 'ui', 'title', 'private-ui', 1, 1, NULL)`)
  await applyConfigCenterRuntime(env, new DatabaseConfigCenter(db))
  expect(env.get('LOG_LEVEL')).toBe('warn')
  const entries = await list()
  expect(entries.filter(row => row.key === 'LOG_LEVEL')).toHaveLength(1)
  expect(entries.find(row => row.key === 'LOG_LEVEL')).toMatchObject({ id: '2', value: 'warn', deletable: true })
  expect(entries.find(row => row.key === 'CUSTOM_FLAG')).toMatchObject({ id: '4', value: '' })
  expect(JSON.stringify(entries)).not.toContain('private-')
  await db.connection().query('DELETE FROM infra_config')
  expect(await list()).toEqual(defaults)
})

describe('装配：可选端口只决定「有没有这三条端点」', () => {
  test('没绑 DATABASE_DEPLOYMENT 时服务仍在，available=false，Controller 交出 undefined', async () => {
    const { root } = await openFixture()

    // `GRM_DB` 是**内部**依赖，绝不写成可选：缺它是装配错误，应当响亮失败。
    // 这里能解析出服务本身，就证明了「缺部署端口不会让容器崩、也不会拖垮别的 Controller」。
    const service = root.di.get(ConnectionSettingsService)
    expect(service.available).toBe(false)
    expect(root.di.get(ConnectionSettingsService)).toBe(service) // @Single()：同一个实例

    // 按类取（理由见 `system-post/tests/post-di.test.ts` 同名用例）。
    const controller = root.di.get(DatabaseConnectionController)
    expect(controller.routeKey).toBe(DATABASE_CONNECTION_PATH)
    // 关键断言：`undefined` 而不是「空 HttpPlugin」。空 HttpPlugin 会把该前缀从 404
    // 变成 405，匿名探测据此就能判断「这台机器有没有这个端点」。
    expect(controller.routeApp).toBeUndefined()

    // 没部署端口时任何动作都是「装配漏了绑定」，而不是静默回一份假状态。
    await expect(service.state()).rejects.toThrow('DATABASE_DEPLOYMENT')
  })

  test('绑上部署端口之后，同一路径上就是 GET / PUT / DELETE', async () => {
    const { root } = await openFixture()
    root.di.bindInstance(DATABASE_DEPLOYMENT, deploymentAt(await temporaryFile()))

    const controller = root.di.get(DatabaseConnectionController)
    expect(controller.routeApp?.routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      `GET ${DATABASE_CONNECTION_PATH}`,
      `PUT ${DATABASE_CONNECTION_PATH}`,
      `DELETE ${DATABASE_CONNECTION_PATH}`,
    ])
  })
})

/** 挂好三条端点的一套东西。 */
async function mounted(file: string): Promise<{
  readonly routes: ReturnType<typeof databaseConnectionHttpPlugin>
  readonly service: ConnectionSettingsService
  readonly db: DbService
}> {
  const { root, db } = await openFixture()
  root.di.bindInstance(DATABASE_DEPLOYMENT, deploymentAt(file))
  const service = root.di.get(ConnectionSettingsService)
  return { routes: databaseConnectionHttpPlugin(service), service, db }
}

describe('三条端点的三道闸门', () => {
  test('401 用旧协议那一句；其余动词在整条路径上是 NOT_HANDLED（→ 405 空体）', async () => {
    const { routes } = await mounted(await temporaryFile())
    const call = callOf(routes)

    for (const method of ['GET', 'PUT', 'DELETE']) {
      const error = await call(method, {}).catch((thrown: unknown) => thrown)
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('未登录或令牌已失效')
      expect(isPlatformError(error) && error.kind).toBe('authentication')
    }
    // 第四条方法不归本模块：回 `NOT_HANDLED`，由适配器按声明表判 405。
    expect(await call('POST', {})).toBe(NOT_HANDLED)
  })

  test('403：角色不对 / 跨租户 / 代访问三种都挡，通配权限不算', async () => {
    const { routes } = await mounted(await temporaryFile())
    const call = callOf(routes)

    for (const context of [
      { principal: principalOf({ roles: ['tenant_admin'] }) },
      { principal: principalOf({ roles: [] }), visitTenantId: OWNER },
      { principal: principalOf(), visitTenantId: '7' },
      { principal: principalOf({ tenantId: '7' }), visitTenantId: '7' },
      // 19 位宿主租户的相邻值：`Number()` 会把两者舍入成同一个 double，必须拒绝。
      { principal: principalOf({ tenantId: '9223372036854775806' }), visitTenantId: OWNER },
    ] satisfies HttpContext[]) {
      const error = await call('GET', context).catch((thrown: unknown) => thrown)
      expect(isPlatformError(error) && error.kind).toBe('authorization')
    }
  })

  test('第三道闸门：令牌说自己是超管，但库里已被撤角色 / 停用 / 换租户 / 删号', async () => {
    const { service, db } = await mounted(await temporaryFile())
    await seedAccount(db, { id: ADMIN_ID, tenantId: OWNER, status: 1, roles: [[1, 'super_admin']] })
    const context: HttpContext = { principal: principalOf(), visitTenantId: OWNER }
    /** `authorize()` 现取流程上下文：直接调服务要自己建帧（HTTP 分发入口会建）。 */
    const authorize = () => runInCall({ context, label: 'case' }, () => service.authorize())

    // 正样本：库里也还是宿主租户的超管。
    await authorize()

    // ① 角色被撤（边表删行）：未过期的旧令牌不能再改实例配置。
    await db.connection().query('DELETE FROM system_user_role WHERE user_id = ?', [ADMIN_ID])
    await expect(authorize()).rejects.toThrow('无权管理数据库连接')
    await db.connection().query('INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [ADMIN_ID, 1])

    // ② 账号被停用。
    await db.connection().query('UPDATE system_users SET status = 0 WHERE id = ?', [ADMIN_ID])
    await expect(authorize()).rejects.toThrow('无权管理数据库连接')
    await db.connection().query('UPDATE system_users SET status = 1 WHERE id = ?', [ADMIN_ID])

    // ③ 账号被挪到别的租户（令牌里的 tenantId 是旧的）。
    await db.connection().query('UPDATE system_users SET tenant_id = ? WHERE id = ?', ['9223372036854775806', ADMIN_ID])
    await expect(authorize()).rejects.toThrow('无权管理数据库连接')
    await db.connection().query('UPDATE system_users SET tenant_id = ? WHERE id = ?', [OWNER, ADMIN_ID])

    // ④ 账号已不存在。
    await db.connection().query('DELETE FROM system_users WHERE id = ?', [ADMIN_ID])
    await expect(authorize()).rejects.toThrow('无权管理数据库连接')

    // ⑤ 完全没有流程上下文（定时任务 / 启动期）：不能因此变成「匿名超管」。
    await expect(service.authorize()).rejects.toMatchObject({ kind: 'authentication' })
  })
})

describe('覆盖文件：读、写、恢复', () => {
  test('没有覆盖文件是常态（ENOENT → null），不是错误', async () => {
    expect(await readOverride(await temporaryFile())).toBeNull()
  })

  test('验证通过才落盘：600 权限、原子替换、凭据不出现在 state() 里', async () => {
    const file = await temporaryFile()
    const { service } = await mounted(file)

    const before = await service.state()
    expect(before).toEqual({
      active: { dialect: 'sqlite', target: 'deployment.sqlite' },
      next: { dialect: 'sqlite', target: 'deployment.sqlite' },
      restartRequired: false,
      overridden: false,
    })

    const input = { dialect: 'postgres', url: 'postgresql://alice:sensitive@db.example:5432/ops' } as const
    await service.save(input)
    expect(await readOverride(file)).toEqual(input)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    // 覆盖文件就是「下次启动」的唯一真相：里面真的有密码，所以权限位是硬要求。
    expect(await readFile(file, 'utf8')).toMatch(/sensitive/)

    const pending = await service.state()
    expect(pending.active).toEqual(before.active)
    expect(pending.next.target).toBe('db.example:5432/ops')
    expect(pending.restartRequired).toBe(true)
    expect(pending.overridden).toBe(true)
    expect(JSON.stringify(pending)).not.toMatch(/alice|sensitive/)

    await service.reset()
    expect(await readOverride(file)).toBeNull()
    expect(await service.state()).toMatchObject({ overridden: false, restartRequired: false })
  })

  test('验证失败不落盘：一次坏配置不能把「下次起不来」写进文件', async () => {
    const file = await temporaryFile()
    const { root } = await openFixture()
    root.di.bindInstance(DATABASE_DEPLOYMENT, deploymentAt(file, null, async () => {
      throw new Error('connect ECONNREFUSED')
    }))
    const service = root.di.get(ConnectionSettingsService)

    await expect(service.save({ dialect: 'postgres', url: 'postgresql://u:p@db:5432/ops' })).rejects.toThrow()
    expect(await readOverride(file)).toBeNull()
  })

  test('startup 与文件一致时不提示重启；不一致才提示', async () => {
    const file = await temporaryFile()
    const startup = { dialect: 'sqlite', filename: 'custom.sqlite' } as const
    // 启动时读到的覆盖立即写回文件里 —— 这正是 `loadDatabaseSettings()` 之后
    // 「进程在跑、文件还在」的常态。
    await writeFile(file, JSON.stringify(startup))
    const { root } = await openFixture()
    root.di.bindInstance(DATABASE_DEPLOYMENT, deploymentAt(file, startup))
    const service = root.di.get(ConnectionSettingsService)

    expect(await service.state()).toMatchObject({ restartRequired: false, overridden: true })

    await service.save({ dialect: 'sqlite', filename: 'other.sqlite' })
    expect(await service.state()).toMatchObject({ restartRequired: true, overridden: true })

    await service.save(startup)
    expect(await service.state()).toMatchObject({ restartRequired: false, overridden: true })
  })
})
