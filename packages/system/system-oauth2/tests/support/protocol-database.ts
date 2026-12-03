/**
 * OAuth2 **协议端点**（`/system/oauth2/**`）用例的真 sql.js 夹具：九张表。
 *
 * ## 为什么不是复用 `database.ts`
 *
 * 那份只建 `system_oauth2_access_token` 一张，服务 `/system/oauth2-token` 的三条
 * 端点。协议端点要读的却是**另外八张**：客户端登记（`system_oauth2_client`）、
 * 刷新令牌（`system_oauth2_refresh_token`），以及 `/user/get` 拼响应时用的
 * 用户 / 部门 / 岗位 / 两张边表 / 字典表。
 *
 * 合成一个夹具会让那三条端点的用例也去建七张它们永不用到的表 —— 而
 * `system-post` 那份的先例是「一个包一份、按被测端点裁剪」。这里同办。
 *
 * ## DDL 逐列对齐 `information_schema`
 *
 * 列集合与可空位照 `wt_imp_jvm` 实测（协议端点读到的列一个不少）：
 *
 * | 表 | 关键可空位 |
 * | --- | --- |
 * | `system_oauth2_client` | `secret` / 四个 `jsonb` / `description` / `logo`… 可空，其余 `NOT NULL` |
 * | `system_oauth2_refresh_token` | `tenant_id` 可空（`client_credentials` 签出的行是 NULL） |
 * | `system_users` | `nickname` / `sex` / `email` / `mobile` / `avatar` 可空 —— `/user/get` 的「NULL 缺键」就验这几列 |
 *
 * 两个 `jsonb` 列在夹具里声明成 `TEXT`：与**本仓描述符**的声明一致
 * （`entity-model` 把 `scopes` / `user_info` 声明成 `simple-json` = 文本列，
 * 见 `entities.ts` 的说明），而不是与 PG 的真类型一致。这正是被测代码要处理
 * 的形状 —— 它必须自己 `JSON.stringify` 写入、自己 `JSON.parse` 读出。
 *
 * ## 时间列写**文本**
 *
 * `create_time` / `expires_time` 声明成 `TIMESTAMP`（SQLite 里是数值亲和性，
 * 不做转换），种子行写 `'2026-12-03 01:50:10.123456'` 这样的原文。与 PG 侧
 * `timestamp without time zone` 的文本同形 —— 被测的 `secondTextOf()` 要截到秒，
 * 给它一个 `Date` 就测不出那件事了。
 */
import { Context, type Fiber } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import {
  DictData,
  OAuth2AccessToken,
  OAuth2Client,
  OAuth2RefreshToken,
  Post,
  SystemDept,
  SystemUser,
  SystemUserDept,
  SystemUserPost,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'

/**
 * 形状像一次函数调用（`datetime('now')` / `julianday(…)`）就当作 **SQL 表达式**原样内联，
 * 否则当文本补引号。与 `database.ts` 里那条同一个判据、同一份理由。
 */
const SQL_EXPRESSION = /^(datetime|strftime|date|time|julianday|unixepoch)\s*\(/

/**
 * 九张表。列序与 `entity-model` 的 `defineEntity` 展开序**不必**相同
 * （本仓读侧一律显式列清单 + `CAST` 投影，从不依赖 `SELECT *` 的列序），
 * 但保持大致相同可以让「夹具 vs 真表」的差异一眼看出来。
 */
const SCHEMA = `
CREATE TABLE system_oauth2_client (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  logo TEXT NOT NULL,
  description TEXT,
  status INTEGER NOT NULL,
  secret TEXT,
  access_token_validity_seconds INTEGER NOT NULL,
  refresh_token_validity_seconds INTEGER NOT NULL,
  redirect_uris TEXT,
  authorized_grant_types TEXT,
  scopes TEXT,
  auto_approve_scopes TEXT,
  authorities TEXT,
  resource_ids TEXT,
  additional_information TEXT,
  PRIMARY KEY (id)
);

CREATE TABLE system_oauth2_refresh_token (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  refresh_token TEXT NOT NULL,
  client_id TEXT NOT NULL,
  scopes TEXT,
  user_id INTEGER NOT NULL,
  user_type INTEGER NOT NULL,
  expires_time TIMESTAMP NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE system_oauth2_access_token (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  access_token TEXT NOT NULL,
  client_id TEXT NOT NULL,
  expires_time TIMESTAMP NOT NULL,
  refresh_token TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  user_type INTEGER NOT NULL,
  scopes TEXT,
  user_info TEXT,
  PRIMARY KEY (id)
);

CREATE TABLE system_users (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  avatar TEXT,
  detail_address TEXT,
  email TEXT,
  entry_date TEXT,
  id_card TEXT,
  login_date TEXT,
  login_ip TEXT,
  mobile TEXT,
  nation TEXT,
  native_place TEXT,
  nickname TEXT,
  password TEXT,
  realname TEXT,
  remark TEXT,
  sex TEXT,
  status INTEGER NOT NULL,
  user_type INTEGER NOT NULL,
  username TEXT NOT NULL,
  work_no TEXT,
  current_area_id INTEGER,
  PRIMARY KEY (id)
);

CREATE TABLE system_dept (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  email TEXT,
  leaf_flag INTEGER,
  name TEXT,
  phone TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  parent_id INTEGER,
  leader_user_id INTEGER,
  PRIMARY KEY (id)
);

CREATE TABLE system_post (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  name TEXT,
  remark TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE system_dict_data (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  color_type TEXT,
  css_class TEXT,
  dict_type TEXT NOT NULL,
  label TEXT NOT NULL,
  remark TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE system_user_dept (
  user_id INTEGER NOT NULL,
  dept_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, dept_id)
);

CREATE TABLE system_user_post (
  user_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
`

/**
 * 本夹具用的九份描述符 —— 全部从**实体声明**投影，不手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」
 * （与 `database.ts` 里 `TOKEN_DESCRIPTOR` 的注释同一条理由）。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  OAuth2Client,
  OAuth2RefreshToken,
  OAuth2AccessToken,
  SystemUser,
  SystemDept,
  Post,
  SystemUserDept,
  SystemUserPost,
  DictData,
].map((definition) => grmModelOf(definition))

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface ProtocolDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 三个顺序点不能换（与 `database.ts` 同源，见那里的注释）：
 * `root.plugin(Db, …)` 时就要给 `naming`、`ready()` 必须在任何 `client()` 之前、
 * `registerDescriptors()` 要在建表**之前**。
 */
export async function openProtocolSqlite(): Promise<ProtocolDatabase> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  await db.ready()
  registerDescriptors(DESCRIPTORS)
  /**
   * **逐条**建表，不能把整段 `SCHEMA` 一次交给 `query()`。
   *
   * `sql.js` 的 `prepare()` 只编译**第一条**语句，后面那些既不执行也不报错 ——
   * 症状是「夹具打开成功、用到第二张表时 `no such table: system_users`」，
   * 而报错位置离真正的缺陷（少执行了八条 DDL）很远。其余包的夹具
   * （`system-post` / `system-user` / `system-auth`）都是这样 `split(';')` 的。
   */
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * 往任意一张表里写一行。
 *
 * `undefined` 的键**整个跳过**（让它落到列默认值）：这是「不写这一列」与
 * 「写 NULL」的区别，而 `/user/get` 的「NULL 缺键」用例两者都要用到。
 *
 * 值的三档写法见 `database.ts` 的 `insertToken()`：数字原样、`null` → `NULL`、
 * 形如函数调用 → 表达式、其余 → 补引号。
 */
export async function insertRow(
  db: Db,
  table: string,
  row: Readonly<Record<string, unknown>>,
): Promise<void> {
  const columns: string[] = []
  const rendered: string[] = []
  for (const [column, value] of Object.entries(row)) {
    if (value === undefined) continue
    columns.push(column)
    if (value === null) {
      rendered.push('NULL')
    } else if (typeof value === 'number') {
      rendered.push(String(value))
    } else {
      const text = String(value)
      rendered.push(SQL_EXPRESSION.test(text) ? text : `'${text.replaceAll("'", "''")}'`)
    }
  }
  await db.connection().query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${rendered.join(', ')})`,
  )
}

/** `system_oauth2_client` 的一行种子（只写关心的列，其余给「上游客户端的常态」）。 */
export interface ClientSeedRow {
  readonly clientId: string
  readonly status?: number
  readonly secret?: string | null
  /** 直接落成 `jsonb` 的**文本**（`'["password"]'`），`null` 表示列是 NULL。 */
  readonly authorizedGrantTypes?: string | null
  readonly scopes?: string | null
  readonly autoApproveScopes?: string | null
  readonly redirectUris?: string | null
  readonly accessTokenValiditySeconds?: number
  readonly refreshTokenValiditySeconds?: number
  readonly name?: string
}

export async function insertClient(db: Db, row: ClientSeedRow): Promise<void> {
  await insertRow(db, 'system_oauth2_client', {
    id: nextId(),
    create_time: '2026-01-01 00:00:00.000000',
    client_id: row.clientId,
    name: row.name ?? row.clientId,
    logo: '',
    status: row.status ?? 1,
    secret: row.secret === undefined ? 's3cret' : row.secret,
    access_token_validity_seconds: row.accessTokenValiditySeconds ?? 1800,
    refresh_token_validity_seconds: row.refreshTokenValiditySeconds ?? 2592000,
    redirect_uris: row.redirectUris === undefined ? null : row.redirectUris,
    authorized_grant_types:
      row.authorizedGrantTypes === undefined ? '["password"]' : row.authorizedGrantTypes,
    scopes: row.scopes === undefined ? '["user.read","user.write"]' : row.scopes,
    auto_approve_scopes: row.autoApproveScopes === undefined ? null : row.autoApproveScopes,
    authorities: null,
    resource_ids: null,
  })
}

/** `system_oauth2_refresh_token` 的一行种子。 */
export interface RefreshSeedRow {
  readonly refreshToken: string
  readonly clientId?: string
  readonly userId?: number
  readonly userType?: number
  readonly tenantId?: number | null
  readonly scopes?: string | null
  /** 相对「现在」的偏移（分钟）。正数 = 未过期。 */
  readonly expiresInMinutes?: number
}

export async function insertRefreshToken(db: Db, row: RefreshSeedRow): Promise<void> {
  const minutes = row.expiresInMinutes ?? 60
  await insertRow(db, 'system_oauth2_refresh_token', {
    id: nextId(),
    create_time: "datetime('now')",
    refresh_token: row.refreshToken,
    client_id: row.clientId ?? 'default',
    scopes: row.scopes === undefined ? '["user.read","user.write"]' : row.scopes,
    user_id: row.userId ?? 1,
    user_type: row.userType ?? 2,
    tenant_id: row.tenantId === undefined ? 2002 : row.tenantId,
    expires_time: `datetime('now', '${minutes >= 0 ? '+' : '-'}${Math.abs(minutes)} minutes')`,
  })
}

/** `system_oauth2_access_token` 的一行种子。 */
export interface AccessSeedRow {
  readonly accessToken: string
  readonly refreshToken?: string
  readonly clientId?: string
  readonly userId?: number
  readonly userType?: number
  readonly tenantId?: number | null
  readonly scopes?: string | null
  readonly userInfo?: string | null
  /** 相对「现在」的偏移（分钟）。正数 = 未过期。给了 {@link expiresTime} 就忽略它。 */
  readonly expiresInMinutes?: number
  /**
   * `expires_time` 的**绝对**文本（`'2030-05-06 07:08:09.999500'`）。
   *
   * `exp` 那条判据要能算，所以有一档必须写死绝对时间 —— 用 `now()` 相对偏移
   * 时断言值随运行时刻漂，只能断言「相差多少秒」，测不出换算错。
   *
   * 写成文本而不是 `Date`：本夹具是 sql.js，它交给应用的是**文本**；
   * `Date` 那一支（`pg` 解过的值）在包内测不到，单独由
   * `protocol-token.test.ts` 直接调 `wallClockMillisOf` 钉。
   */
  readonly expiresTime?: string
}

export async function insertAccessToken(db: Db, row: AccessSeedRow): Promise<void> {
  const minutes = row.expiresInMinutes ?? 60
  await insertRow(db, 'system_oauth2_access_token', {
    id: nextId(),
    create_time: "datetime('now')",
    access_token: row.accessToken,
    refresh_token: row.refreshToken ?? 'rt',
    client_id: row.clientId ?? 'default',
    user_id: row.userId ?? 1,
    user_type: row.userType ?? 2,
    tenant_id: row.tenantId === undefined ? 2002 : row.tenantId,
    scopes: row.scopes === undefined ? '["user.read","user.write"]' : row.scopes,
    user_info: row.userInfo === undefined ? null : row.userInfo,
    expires_time: row.expiresTime
      ?? `datetime('now', '${minutes >= 0 ? '+' : '-'}${Math.abs(minutes)} minutes')`,
  })
}

/**
 * `system_users` 的一行种子。
 *
 * ## 每个可空列的默认值都是 `null`，不是「一个正常值」
 *
 * `/user/get` 的核心判据就是「这一列为 NULL 时响应里**缺键**」。夹具若给
 * 一个默认的非空串，那十八条用例会全部变成「全字段」那一档，缺键规则一条都测不到 ——
 * 而且它们会全绿。唯一例外是 `nickname`（真库里 `id=1` 那行是 `管理员`，
 * 缺省照抄它）。
 *
 * ## `updateTime` 用「显式 `undefined`」区分「不写」与「写 NULL」
 *
 * 两个都省略在 SQL 上都可以落成 NULL（`insertRow` 会把 `undefined` 的键整个跳过），
 * 但本夹具里 `update_time` 的缺省就是 NULL，所以这里只为让调用点读起来直白。
 */
export interface UserSeedRow {
  readonly id: number
  readonly username?: string
  readonly nickname?: string | null
  readonly sex?: string | null
  readonly status?: number
  readonly tenantId?: number | null
  readonly userType?: number
  readonly password?: string | null
  readonly createTime?: string
  readonly updateTime?: string | null
  readonly email?: string | null
  readonly mobile?: string | null
  readonly avatar?: string | null
  /** 明细地址。给值时验「它出现在响应里且键序在 `avatar` 之后」。 */
  readonly detailAddress?: string | null
  /** `date` 列：库里写 `2026-03-04`，响应里**不补** `00:00:00`。 */
  readonly entryDate?: string | null
  readonly idCard?: string | null
  readonly loginDate?: string | null
  readonly loginIp?: string | null
  readonly nation?: string | null
  readonly nativePlace?: string | null
  readonly realname?: string | null
  readonly remark?: string | null
  readonly workNo?: string | null
  /** 审计列：`/user/get` **不**把它们投影进响应，但 `/user/update` 要验「它们不变」。 */
  readonly creator?: number | null
  readonly updater?: number | null
}

export async function insertUser(db: Db, row: UserSeedRow): Promise<void> {
  await insertRow(db, 'system_users', {
    id: row.id,
    create_time: row.createTime ?? '2026-10-30 07:44:55.064667',
    // `update_time` 的默认值是 `null`（不是「现在」）：`/user/get` 要验
    // 「这一列在库里是 NULL 时响应里也缺键」，而不能是夹具补出来的时间。
    update_time: row.updateTime === undefined ? null : row.updateTime,
    tenant_id: row.tenantId === undefined ? 2002 : row.tenantId,
    nickname: row.nickname === undefined ? '管理员' : row.nickname,
    sex: row.sex === undefined ? null : row.sex,
    status: row.status ?? 1,
    user_type: row.userType ?? 2,
    username: row.username ?? `u${row.id}`,
    password: row.password === undefined ? '$2b$10$notarealhash' : row.password,
    email: row.email === undefined ? null : row.email,
    mobile: row.mobile === undefined ? null : row.mobile,
    avatar: row.avatar === undefined ? null : row.avatar,
    detail_address: row.detailAddress === undefined ? null : row.detailAddress,
    entry_date: row.entryDate === undefined ? null : row.entryDate,
    id_card: row.idCard === undefined ? null : row.idCard,
    login_date: row.loginDate === undefined ? null : row.loginDate,
    login_ip: row.loginIp === undefined ? null : row.loginIp,
    nation: row.nation === undefined ? null : row.nation,
    native_place: row.nativePlace === undefined ? null : row.nativePlace,
    realname: row.realname === undefined ? null : row.realname,
    remark: row.remark === undefined ? null : row.remark,
    work_no: row.workNo === undefined ? null : row.workNo,
    creator: row.creator === undefined ? null : row.creator,
    updater: row.updater === undefined ? null : row.updater,
  })
}

/**
 * 覆盖式写一行用户：先删同 id 再插。
 *
 * 一条用例里要摆两种列组合（「这一列 NULL」与「这一列有值」）时，第二次
 * `insertUser()` 会撞主键。而重开一个夹具（再建九张表、再种令牌）会让
 * 「两档只差一列」这件事在用例里看不出来。
 *
 * 删的是**同一 id**，所以夹具里其余行（令牌、部门、岗位）不动 —— 那正是
 * 「只改这一列，再看响应」需要的语义。
 */
export async function replaceUser(db: Db, row: UserSeedRow): Promise<void> {
  await db.connection().query('delete from system_users where id = ?', [row.id])
  await insertUser(db, row)
}

/** `system_dept` 的一行种子。 */
export interface DeptSeedRow {
  readonly id: number
  readonly name?: string | null
  readonly status?: number
  readonly sort?: number | null
  readonly leafFlag?: boolean
  readonly email?: string | null
  readonly phone?: string | null
  readonly tenantId?: number | null
  readonly createTime?: string
  readonly updateTime?: string | null
}

export async function insertDept(db: Db, row: DeptSeedRow): Promise<void> {
  await insertRow(db, 'system_dept', {
    id: row.id,
    create_time: row.createTime ?? '2021-01-05 17:03:47.000000',
    update_time: row.updateTime === undefined ? '2025-03-29 15:47:53.000000' : row.updateTime,
    tenant_id: row.tenantId === undefined ? 2002 : row.tenantId,
    name: row.name === undefined ? '水处理厂' : row.name,
    status: row.status ?? 1,
    sort: row.sort === undefined ? 0 : row.sort,
    // `leaf_flag` 在 pg 是 `boolean`、在 sql.js 上 TypeORM 读成 `0`/`1` ——
    // 夹具写 `0`/`1` 与写 `true`/`false` 都能被 `selects()` 读回，见 `entities.ts` 第三条纪律。
    leaf_flag: row.leafFlag === false ? 0 : 1,
    email: row.email === undefined ? 'ry@qq.com' : row.email,
    phone: row.phone === undefined ? '15888888888' : row.phone,
  })
}

/** `system_post` 的一行种子。 */
export interface PostSeedRow {
  readonly id: number
  readonly code?: string
  readonly name?: string | null
  readonly status?: number
  readonly sort?: number | null
  readonly remark?: string | null
}

export async function insertPost(db: Db, row: PostSeedRow): Promise<void> {
  await insertRow(db, 'system_post', {
    id: row.id,
    create_time: '2026-01-02 03:04:05.000000',
    update_time: null,
    code: row.code ?? `p${row.id}`,
    name: row.name === undefined ? '岗' : row.name,
    remark: row.remark === undefined ? null : row.remark,
    sort: row.sort === undefined ? 0 : row.sort,
    status: row.status ?? 1,
  })
}

/**
 * `system_dict_data` 的一行种子。
 *
 * `deleted` 显式给 `0`：这一列有 `DEFAULT 0`，但不写它就看不出
 * 「读侧带不带 `deleted <> 1`」（被测代码自己过滤，见 `dictLabelsOf()`）。
 */
export async function insertDict(
  db: Db,
  row: { readonly id: number; readonly dictType: string; readonly value: string; readonly label: string; readonly deleted?: number },
): Promise<void> {
  await insertRow(db, 'system_dict_data', {
    id: row.id,
    create_time: '2026-01-01 00:00:00.000000',
    update_time: null,
    deleted: row.deleted ?? 0,
    dict_type: row.dictType,
    label: row.label,
    sort: 0,
    status: 0,
    value: row.value,
  })
}

/**
 * 自增编号：本夹具的表全是 `INTEGER PRIMARY KEY`，而**被测代码不读 `id`**（除了
 * `depts[]` / `posts[]` 里的投影）。种子行自己给 id 时会更明确，所以这个只服务
 * 「一行里必须有 id、而那条用例不关心它」的场合（客户端 / 令牌 / 字典）。
 */
let SEQUENCE = 10_000
function nextId(): number {
  SEQUENCE += 1
  return SEQUENCE
}

/** 表里现在的行数 —— 断言「有没有写进去」时用（比读回具体行更抗漂移）。 */
export async function rowCountOf(db: Db, table: string): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>(`select count(*) as n from ${table}`)
  return Number(result.rows[0]?.n ?? 0)
}

/** 一条 `select 1`：证明夹具连得上（用例的 `beforeEach` 里用它挡「静默空库」）。 */
export async function pingOf(db: Db): Promise<boolean> {
  const result = await db.connection().query<{ one: unknown }>('select 1 as one')
  return Number(result.rows[0]?.one ?? 0) === 1
}
