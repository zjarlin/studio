import type { Env, EnvOverrides } from '@zjarlin/config-center/shared/config'
import type { MigrationBundle, MigrationRuntime } from '@zjarlin/flyway-ts/backend'
import { createMigrationRuntime as createPackageMigrationRuntime } from '@zjarlin/flyway-ts/backend'
import type { DbConnectOptions, DbConnection } from '@zjarlin/tgm-ext/contract'
import { grmDriverOf } from '@zjarlin/tgm-ext/drivers'
import { nodeConnectOptions, openNodeConnection } from '@zjarlin/tgm-ext/node-connection'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { lstat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { describeConnection } from './connection-policy.ts'
import { readOverride } from './deployment.ts'
import type { DatabaseDeployment } from './connection-model.ts'
import type { ConnectionInput, ConnectionView } from '../../shared/index.ts'

/**
 * 「数据库连接的部署事实」：`Env` → 连接参数 / 迁移参数 / 连通性自检 / 端口。
 *
 * 这一整层原先住在 `backend-ts/src/app/host/database/{runtime,settings}.ts`。
 * 搬进本包的理由是它**只在部署形态成立**：连接哪个库、覆盖文件放哪、探测怎么算
 * 成功，全部是「数据库连接设置」这个领域的事；换一个宿主形态（浏览器、桌面壳、
 * CLI）仍要回答同样的问题。
 *
 * ## 它为什么不在 `tgm-ext`
 *
 * `tgm-ext` 只认摊平后的 `DbConnectOptions`，不认识 `Env`。而这里的每一行都先读
 * `DB_*` / `DATABASE_URL` / `SQLITE_LOCATION` / `DB_SETTINGS_FILE` —— 那是
 * `@zjarlin/config-center` 的 schema。`config-center` 依赖 `tgm-ext`（它注入
 * `GRM_DB`、插件依赖 `HostGrmCompiletimePlugin`），所以 `tgm-ext` 反向 import
 * `config-center` 就是一条真实的包级环。本包同时依赖两边，正好是这一层的落点。
 *
 * Node / Bun 的 SQLite 由 `@zjarlin/tgm-ext/node-connection` 用 better-sqlite3 打开，
 * 本文件不再注入 `sql.js` 建库工厂。浏览器形态不 import 本文件。
 */

/** 迁移历史里的执行者名。 */
export interface DatabaseRuntimeOptions {
  /**
   * `flyway_schema_history.installed_by`。
   *
   * 默认值是**历史行为**：`process.env.USER`，取不到时 `'backend-ts'`。182 上的
   * 历史表已经有这个值，直接改用包里的中性默认（`flyway-ts`）会让同一个库出现
   * 两种执行者名。
   *
   * 单独做成选项是为了让测试能钉住「宿主确实传了旧值」，而不是断言进程环境。
   */
  readonly installedBy?: string | undefined
}

/**
 * `Env` → `MigrationRuntime`。
 *
 * 引擎（Flyway 兼容层、双方言执行器、启动门禁）只有一份，住在
 * `@zjarlin/flyway-ts/backend`。本函数只做宿主才有资格做的事：把 `DB_*` 摊成包的
 * 中性参数、把 `installed_by` 的旧值传回去。迁移包本身不认识 `Env`。
 */
export function createDatabaseMigrationRuntime(
  env: Env,
  bundle: MigrationBundle,
  options: DatabaseRuntimeOptions = {},
): MigrationRuntime {
  const dialect = env.get('DB_DIALECT')
  // `schema` 只在 PostgreSQL 有意义；`exactOptionalPropertyTypes` 下不能传
  // 「显式的 undefined」，所以要条件展开而不是直接写 `schema: undefined`。
  const migration = {
    ...(dialect === 'postgres' ? { schema: env.get('DB_SCHEMA') } : {}),
    outOfOrder: env.get('DB_OUT_OF_ORDER'),
    ignoreMissing: env.get('DB_IGNORE_MISSING'),
    installedBy: options.installedBy ?? installedByOfProcess(),
  }
  // 连接参数按方言取：SQLite 不读 DB_HOST / DB_PORT / DB_PASSWORD，因此不会因为
  // 单机部署没配这些 postgres 字段而报错；postgres 用拆字段时则逐项 require。
  const password = env.get('DB_PASSWORD')
  const connection = dialect === 'postgres'
    ? env.get('DATABASE_URL') !== undefined
      ? { url: env.require('DATABASE_URL') }
      : { host: env.require('DB_HOST'), port: env.require('DB_PORT') }
    : { location: resolve(env.get('SQLITE_LOCATION')) }
  return createPackageMigrationRuntime(
    {
      database: dialect,
      ...connection,
      databaseName: env.get('DB_NAME'),
      username: env.get('DB_USER'),
      ...(password === undefined ? {} : { password }),
      enabled: env.get('DB_MIGRATION_ENABLED'),
      migration,
    },
    bundle,
  )
}

/**
 * `Env` → `tgm-ext` 的连接参数。
 *
 * 池参数是宿主事实（`DB_*`），驱动只接受摊平后的字段。**导出**给用例直接断言
 * 「`DB_*` 摊成了什么」—— 这是它唯一可被独立验证的部分（真去连库要把错误分类、
 * 认证失败等一起卷进来，那属于集成验收）。删掉这条导出等于让「配了 `DB_HOST`
 * 却连到缺省库」只能靠生产环境发现。
 */
export async function businessConnectOptions(env: Env): Promise<DbConnectOptions> {
  const password = env.get('DB_PASSWORD')
  const dialect = env.get('DB_DIALECT')
  return nodeConnectOptions(
    dialect === 'postgres'
      ? {
        dialect,
        // `DATABASE_URL` 优先于拆开的连接字段；两者都给时以连接串为准（pg 的语义）。
        ...(env.get('DATABASE_URL') === undefined
          ? { host: env.require('DB_HOST'), port: env.require('DB_PORT') }
          : { url: env.require('DATABASE_URL') }),
        database: env.get('DB_NAME'),
        user: env.get('DB_USER'),
        ...(password === undefined ? {} : { password }),
        connectionTimeoutMillis: 10_000,
        max: 5,
        // 迁移引擎自己有 `pg.Client`，业务池再来一份 5 条就是 10 条；PG 默认上限 100。
        statementTimeoutMillis: 30_000,
      }
      : { dialect, location: env.get('SQLITE_LOCATION') },
  )
}

/**
 * 打开业务连接；SQLite 文件已由迁移通道完成初始化。
 *
 * 方言 → 驱动只有 `grmDriverOf()` 一处映射（在 `@zjarlin/tgm-ext/drivers`）。
 */
export async function openBusinessDatabaseConnection(env: Env): Promise<DbConnection> {
  const dialect = env.get('DB_DIALECT')
  const password = env.get('DB_PASSWORD')
  return openNodeConnection(
    dialect === 'postgres'
      ? {
        dialect,
        ...(env.get('DATABASE_URL') === undefined
          ? { host: env.require('DB_HOST'), port: env.require('DB_PORT') }
          : { url: env.require('DATABASE_URL') }),
        database: env.get('DB_NAME'),
        user: env.get('DB_USER'),
        ...(password === undefined ? {} : { password }),
        connectionTimeoutMillis: 10_000,
        max: 5,
        statementTimeoutMillis: 30_000,
      }
      : { dialect, location: env.get('SQLITE_LOCATION') },
  )
}

/**
 * 迁移历史里那一列的执行者名。
 *
 * `globalThis.process` 而不是直接 `process`：本文件也被契约测试在非 CLI 上下文里
 * 调用 —— 走 globalThis 才不会有「只在有 `process` 的环境下能求值」的模块级常量。
 */
function installedByOfProcess(): string {
  const runtime = globalThis as typeof globalThis & {
    readonly process?: { readonly env?: Readonly<Record<string, string | undefined>> }
  }
  return runtime.process?.env?.USER || 'backend-ts'
}

/** 部署事实里**在连库之前就能定下来**的那一半。 */
export interface DatabaseStartupFacts {
  /** 覆盖文件的绝对路径（`.database-connection.json`）。 */
  readonly file: string
  /** **部署配置**（应用覆盖之前）的连接描述；没有覆盖时它就是页面的「当前连接」。 */
  readonly view: ConnectionView
  /** 启动时读到的覆盖；`null` = 用部署配置（`.env` 里那一组）。 */
  readonly startup: ConnectionInput | null
  /** 部署配置的 SQLite 目录：覆盖里的 `filename` 相对它解析，自检也在它下面找文件。 */
  readonly directory: string
}

/**
 * 部署配置 + 覆盖文件 → 最终连接参数与**部署事实的另一半**。
 *
 * ## 为什么它分两步
 *
 * 覆盖文件里的连接（`startup`）会改变「这次到底连哪个库」，而宿主租户
 * （`ownerTenant`）是**从这个库读出来的**。所以顺序只能是
 *
 * 1. {@link resolveDatabaseConfiguration}：读覆盖文件、定下最终连接参数 ——
 *    **不需要连库**；
 * 2. 调用方按这份配置迁移 + 开连接；
 * 3. {@link createDatabaseDeployment}：拿**已解析的宿主租户**产出部署端口。
 *
 * 把三步并成一个函数就得在内部自己开一条连接，而那条连接既不是迁移用的、
 * 也不是业务用的 —— 它只是为了让一个数字读得出来。多一条连接意味着 SQLite
 * 形态下多开一份库文件句柄，PG 形态下多一个池。
 */
export async function resolveDatabaseConfiguration(base: Env): Promise<{
  readonly config: Env
  readonly facts: DatabaseStartupFacts
}> {
  const directory = dirname(resolve(base.get('SQLITE_LOCATION')))
  // `DB_SETTINGS_FILE` 是 schema 里的**派生键**（与 SQLite 库同目录），不是可选键。
  const file = resolve(base.get('DB_SETTINGS_FILE'))
  const startup = await readOverride(file)
  // `view` 必须用覆盖**之前**的配置算：用覆盖后的配置算会让页面的「当前连接」
  // 恒等于「下次启动」，`restartRequired` 永远是 false。
  const view = deploymentView(base)
  // 覆盖文件产出一份**新的** `Env`：原实例保持「部署配置」的样子，诊断与
  // `view` 都能说清「覆盖前是什么」。
  const patch: EnvOverrides = {}
  if (startup?.dialect === 'postgres') {
    patch.DB_DIALECT = 'postgres'
    patch.DATABASE_URL = startup.url
  } else if (startup?.dialect === 'sqlite') {
    patch.DB_DIALECT = 'sqlite'
    patch.SQLITE_LOCATION = resolve(directory, startup.filename)
    // `with()` 用展开复制，`undefined` 会覆盖掉原值；这里显式删除旧连接串。
    patch.DATABASE_URL = undefined
  }
  const config = Object.keys(patch).length === 0 ? base : base.with(patch)
  return { config, facts: { file, view, startup, directory } }
}

/**
 * 把「连库前的事实 + 已解析的宿主租户」拼成部署端口。
 *
 * 这里**不自己查租户**：`ownerTenant` 由调用方（宿主租户插件）查过一遍，而
 * `HOST_OWNER_TENANT` 与 `DATABASE_DEPLOYMENT.ownerTenant` 必须是**同一个值**。
 * 两处各查一次的话，中间夹一条迁移或一次人工改 `admin.tenant_id` 就能让
 * 「谁能改数据库地址」与「用户默认租户」分叉，而那种偏差只在授权端点上表现为偶发 403。
 */
export function createDatabaseDeployment(
  facts: DatabaseStartupFacts,
  ownerTenant: string,
): DatabaseDeployment {
  return {
    file: facts.file,
    // 只有宿主租户的超级管理员能改实例级配置；这个值来自部署配置或库本身，不来自请求。
    ownerTenant,
    view: facts.view,
    startup: facts.startup,
    verify: async (value: ConnectionInput) => {
      try {
        await probeConnection(value, facts.directory)
      } catch {
        // 驱动异常可能含连接参数，不能回显给浏览器。
        throw platformError('validation', '连接检查失败，请核对凭据，或确认 SQLite 文件存在且可读写')
      }
    },
  }
}

/** 部署配置（覆盖之前）的连接描述。 */
function deploymentView(env: Env): ConnectionView {
  if (env.get('DB_DIALECT') === 'sqlite') {
    return { dialect: 'sqlite', target: basename(env.get('SQLITE_LOCATION')) }
  }
  const url = env.get('DATABASE_URL')
  if (url !== undefined) return describeConnection({ dialect: 'postgres', url })
  // 拆字段连接：host / port 是条件必填键。缺了就报，不回退到 127.0.0.1:5432。
  return {
    dialect: 'postgres',
    target: `${env.require('DB_HOST')}:${env.require('DB_PORT')}/${env.get('DB_NAME')}`,
  }
}

const PROBE_TIMEOUT_MILLIS = 5_000

/**
 * 用真实驱动打开**候选**连接并跑一条只读语句，成功即视为可用。
 *
 * 两处方言差异都被驱动吸收：PostgreSQL 是池 + `SELECT 1`；SQLite 是
 * better-sqlite3 直接打开文件 —— 字节不是 SQLite 文件时构造期就抛，
 * 比手工比对文件头更准。
 *
 * 探测的语义与「建库」不同，所以文件级前置条件（必须存在且是普通文件）留在这里：
 * 业务驱动把「文件不存在」定义成首次启动的空库，而探测必须反着判。
 *
 * 打开是读写模式，文件不可写时构造期就失败，权限口径与以前「关闭时回写」一致。
 */
async function probeConnection(value: ConnectionInput, directory: string): Promise<void> {
  if (value.dialect === 'postgres') {
    const connection = postgresDriver.connect({ url: value.url, connectionTimeoutMillis: PROBE_TIMEOUT_MILLIS })
    try {
      await connection.query('SELECT 1')
    } finally {
      await connection.close()
    }
    return
  }
  const path = resolve(directory, value.filename)
  if (!(await lstat(path)).isFile()) throw new Error('不是普通文件')
  const connection = await openNodeConnection({ dialect: 'sqlite', location: path })
  try {
    await connection.query('SELECT count(*) FROM sqlite_master')
  } finally {
    await connection.close()
  }
}

/**
 * 方言 → 驱动名的再导出。
 *
 * 消费方（宿主 / CLI / worker）一直按「数据库设置」的出口取这一份映射；实现归
 * `@zjarlin/tgm-ext/drivers` —— 驱动表在那边，映射不该有两份。
 */
export { grmDriverOf }
