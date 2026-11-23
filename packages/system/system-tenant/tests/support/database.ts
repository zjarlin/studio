import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import {
  Area,
  DictData,
  LowcodeRuntimeContract,
  Post,
  RoleMenuMapping,
  SystemDept,
  SystemMenu,
  SystemRole,
  SystemUser,
  SystemUserDept,
  SystemUserPost,
  SystemUserRole,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import { SYSTEM_TENANT_ENTITIES } from '../../backend/entities.ts'

/**
 * `/system/tenant` 与 `/system/tenant-package` 两份用例共用的**真 sql.js** 夹具。
 *
 * 四张表：`system_tenant`、`system_tenant_package`、`system_users`
 * （`contactUser` 那 22 个标量要从真表读）与 `system_dict_data`
 * （`status_dictText` 必须真查字典才翻得出来）。
 *
 * DDL 逐字对齐迁移：
 * - `system_tenant` / `system_tenant_package` ←
 *   `V20260926_110007__system_tenant_baseline.sql`（SQLite 侧），列集合与
 *   `V1000.1160550673__model_jimmer_generated.sql`（PG 侧）同形；
 * - `system_users` ← `V20260926_110008__system_user_baseline.sql`；
 * - `system_dict_data` ← `V20260926_110003__system_foundation_baseline.sql`。
 *
 * 种子**逐字照抄** `V20260702_170300__system_tenant_initial_data.sql` 的两条租户
 * （`1` / `121` / `122`）与一条套餐（`111`）里可核对的字段，另外补两行边界行
 * （空站点 / 悬空外键、空菜单套餐），每行都在下面的注释里写明它守哪一条判据 ——
 * 自造一套数字等于换了一套期望值，「测试全绿但线上分叉」的经典来源。
 *
 * ## 为什么 `system_user_sex` 一行都不插
 *
 * 真库（182，`wt_dept_cmp`）里 `SELECT * FROM system_dict_data WHERE dict_type
 * LIKE 'system_user%'` 回 **0 行**（`tenant-probe16.py`），而 `personInCharge.sex_dictText`
 * 仍然出 `男`。原因在 JVM：`DictionaryLabelProviderImpl` 是
 * `staticLabels + databaseLabels`，`system_user_sex` 的 `1=男 2=女` 来自
 * `DictionaryCatalog.kt` 的硬编码。夹具照抄「库里没有」这个真实状态，
 * 静态兜底一旦被删就会有一条用例立刻变红。
 */
const SCHEMA = `
CREATE TABLE system_tenant (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  account_count INTEGER,
  contact_mobile TEXT,
  contact_name TEXT,
  expire_time TEXT,
  name TEXT NOT NULL,
  status INTEGER NOT NULL,
  websites TEXT,
  contact_user_id INTEGER,
  package_id INTEGER,
  PRIMARY KEY (id)
);
CREATE TABLE system_tenant_package (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  name TEXT NOT NULL,
  remark TEXT,
  status INTEGER NOT NULL,
  menu_ids TEXT,
  PRIMARY KEY (id)
);
CREATE TABLE system_users (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  remark TEXT,
  status INTEGER NOT NULL,
  username TEXT NOT NULL,
  password TEXT,
  nickname TEXT,
  email TEXT,
  mobile TEXT,
  sex TEXT,
  avatar TEXT,
  login_ip TEXT,
  login_date TEXT,
  current_area_id INTEGER,
  detail_address TEXT,
  entry_date TEXT,
  id_card TEXT,
  nation TEXT,
  native_place TEXT,
  realname TEXT,
  work_no TEXT,
  user_type INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE TABLE system_role (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  sort INTEGER,
  name TEXT,
  tenant_id INTEGER,
  remark TEXT,
  status INTEGER NOT NULL,
  type INTEGER,
  data_scope INTEGER,
  data_scope_dept_ids TEXT,
  PRIMARY KEY (id)
);
CREATE TABLE system_dept (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  name TEXT,
  tenant_id INTEGER,
  sort INTEGER,
  parent_id INTEGER,
  status INTEGER NOT NULL,
  leaf_flag INTEGER NOT NULL DEFAULT 0,
  leader_user_id INTEGER,
  phone TEXT,
  email TEXT,
  PRIMARY KEY (id)
);
CREATE TABLE system_post (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  name TEXT,
  remark TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE TABLE system_menu (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  always_show INTEGER,
  component TEXT,
  component_name TEXT,
  icon TEXT,
  keep_alive INTEGER,
  name TEXT NOT NULL,
  path TEXT,
  permission TEXT,
  sort INTEGER NOT NULL,
  status INTEGER NOT NULL,
  type INTEGER NOT NULL,
  visible INTEGER,
  parent_id INTEGER,
  PRIMARY KEY (id)
);
CREATE TABLE system_user_role (
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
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
CREATE TABLE role_menu_mapping (
  role_id INTEGER NOT NULL,
  menu_id INTEGER NOT NULL,
  PRIMARY KEY (role_id, menu_id)
);
CREATE TABLE system_area (
  id INTEGER NOT NULL,
  name TEXT,
  type INTEGER,
  parent_id INTEGER,
  PRIMARY KEY (id)
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT NOT NULL,
  contract_config TEXT
);
CREATE TABLE system_dict_data (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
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
`

/**
 * 夹具的表声明 —— 全部从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 * 生产路径上这些表由 `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` +
 * `SYSTEM_TENANT_ENTITIES` 注册。
 */
const ENTITIES = [
  ...SYSTEM_TENANT_ENTITIES,
  SystemUser, SystemRole, SystemDept, Post, SystemMenu, Area, DictData,
  LowcodeRuntimeContract,
  // 四张边表**也要描述符**：它们是复合主键（建不出模型），写侧走
  // `db.selectsIn()` / `db.insertsIn()` / `db.deletesIn()`，那三条端口只读描述符。
  SystemUserRole, SystemUserDept, SystemUserPost, RoleMenuMapping,
] as const

const DESCRIPTORS: readonly ModelDescriptor[] = ENTITIES.map(grmModelOf)

/**
 * 复合主键表的模型名 —— **必须逐个点名**，不能靠「描述符对象相等」去筛。
 *
 * 走 `splitModelsOfDescriptors()`（与装配层 `registerGrmModels()` 同一条路径）时，
 * 失败清单里给的是**模型名**；早先这里写过
 * `DESCRIPTORS.filter((d) => !COMPOSITE_DESCRIPTORS.includes(d))`，而
 * `COMPOSITE_DESCRIPTORS` 是**另一批** `grmModelOf(...)` 的产物 —— 两次投影得到两个
 * 不同对象，`includes()` 恒为 `false`，于是四张边表照样进了 `modelOfDescriptor()`，
 * 每个 `harness()` 都在**打开连接**这一步抛错 —— 四份用例整片红，红的理由是夹具，
 * 不是被测代码：
 *
 * ```
 * error: grm-db: 模型 SystemUserRole（表 system_user_role）是复合主键（userId + roleId），
 *   而 ts-grm 的 model() 只收一个 idKey。…
 *   at openTenantSqlite (tests/support/database.ts:300:8)
 * ```
 */
const COMPOSITE_MODELS: readonly string[] = [
  SystemUserRole, SystemUserDept, SystemUserPost, RoleMenuMapping,
].map((schema) => String(schema.options.name))

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface TenantDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换（与 `system-post/tests/support/database.ts` 同一份理由）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外挂在**命名策略**上，
 *    `prop` 没有列名入口，晚给会得到「驼峰属性被当列名」的 `no such column`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `grm-db: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. `splitModelsOfDescriptors()` 顺带把复合主键表的描述符登记掉（见
 *    {@link COMPOSITE_MODELS}）—— 写侧的 `db.selectsIn()` / `db.insertsIn()` /
 *    `db.deletesIn()` 只读描述符、不要模型；
 * 5. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃。
 */
export async function openTenantSqlite(): Promise<TenantDatabase> {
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
  // 与装配层同一个入口：能建的建、建不了的带着原因交回（那四张边表只登记描述符）。
  const { models, skipped } = splitModelsOfDescriptors(DESCRIPTORS)
  const skippedNames = skipped.map((entry) => entry.model).sort()
  const expected = [...COMPOSITE_MODELS].sort()
  if (skippedNames.join(',') !== expected.join(',')) {
    throw new Error(
      `system-tenant 夹具：建不出模型的表与预期不符 —— 实际 [${skippedNames.join(', ')}]，`
        + `预期 [${expected.join(', ')}]。原始原因：${skipped.map((entry) => entry.reason).join(' | ')}`,
    )
  }
  db.registerModels('system-tenant-tests', models)
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.connection().query(trimmed)
    }
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * 直接发一条参数化 SQL（夹具准备与断言用）。
 *
 * 为什么不让夹具也走写端口：这里要的是「把库填成迁移脚本的样子」与「读回落库原文」，
 * 用被测代码（`saveModel` / `queries`）作前置会让它们一坏所有用例一起红，
 * 而红的地方看起来是用例自己的夹具。
 */
export async function query<Row extends object = Record<string, unknown>>(
  db: Db,
  sql: string,
  params?: readonly unknown[],
): Promise<{ rows: Row[]; rowCount: number }> {
  return await db.connection().query<Row>(sql, params)
}

/** 生产种子里的一行租户。`null` 是库里的 NULL（读侧整个键不出现）。 */
export interface TenantSeedRow {
  readonly id: number
  readonly name: string
  readonly status: number
  /** JSON 文本（PG 侧是 `jsonb`、SQLite 侧是 `TEXT`），`null` 是没配站点。 */
  readonly websites: string | null
  readonly contactUserId?: number | null
  readonly packageId?: number | null
  readonly expireTime: string | null
  readonly accountCount?: number | null
  readonly contactName?: string | null
  readonly contactMobile?: string | null
  readonly createTime?: string
  readonly updateTime?: string | null
}

/**
 * 三行租户。
 *
 * | 行 | 守哪一条判据 |
 * | --- | --- |
 * | `2001` | 正常行：全字段、`websites` 三个站点（`conflict.test` 与 2002 共有一个，用来测冲突） |
 * | `2002` | `status = 9`（`common_status` 里没有这个值）→ **`status_dictText` 整个键消失**；`expire_time` 为 `null` |
 * | `2003` | `websites = '[]'` → **键在、值是空数组**；外键 `999999` 悬空 → `contactUser` 键消失、`contactUserId` 为 `null` |
 */
export const TENANT_SEED: readonly TenantSeedRow[] = [
  {
    id: 2001, name: '天津北玻', status: 1,
    websites: '["conflict.test","shared.test","probe.example.test"]',
    contactUserId: 2, packageId: 111,
    expireTime: '2099-02-19 17:14:16',
    accountCount: 30, contactName: '探针联系人', contactMobile: '15601691311',
    createTime: '2021-01-05 17:03:47', updateTime: '2025-08-19 05:18:41',
  },
  {
    id: 2002, name: '水处理厂', status: 9,
    websites: '["conflict.test","shared.test"]',
    contactUserId: 2, packageId: 111,
    expireTime: null,
    createTime: '2022-02-22 00:56:14', updateTime: '2025-08-19 21:19:29',
  },
  {
    id: 2003, name: '空站点租户', status: 1,
    websites: '[]',
    contactUserId: 999999, packageId: 999999,
    expireTime: null,
    createTime: '2022-03-07 21:37:58', updateTime: '2025-09-06 20:44:42',
  },
]

/** 生产种子里的一行套餐。 */
export interface PackageSeedRow {
  readonly id: number
  readonly name: string
  readonly status: number
  readonly remark: string | null
  /** JSON 文本；`null` 是没配菜单。 */
  readonly menuIds: string | null
  readonly createTime?: string
  readonly updateTime?: string | null
}

/**
 * `V20260702_170300__system_tenant_initial_data.sql` 里 `id = 111` 的 `menu_ids`
 * **原文**（一长串 256 个菜单编号）。
 *
 * 从迁移里读而不是在测试里抄一遍：那串 1264 个字符抄错一位不会报错，只会让
 * 「`menuIds` 顺序与内容逐字相同」这条断言变成在两份手抄文本之间比 —— 而它本来
 * 要证明的是「真种子的那串能原样出来」。
 */
function packageMenuIdsJson(): string {
  const migration = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../../lib/system/tenant/src/main/resources/db/migration'
      + '/V20260702_170300__system_tenant_initial_data.sql',
  )
  const sql = readFileSync(migration, 'utf8')
  const match = /(\[[0-9,]+\])'::jsonb/.exec(sql)
  if (match === null) {
    throw new Error('租户种子迁移里找不到 menu_ids 的 jsonb 数组字面量')
  }
  return match[1] as string
}

/** 三行套餐：真种子 `111`、空菜单 `112`、小菜单 `113`（有序等值用例用它）。 */
export const PACKAGE_SEED: readonly PackageSeedRow[] = [
  {
    id: 111, name: '普通套餐', status: 0, remark: '小功能',
    menuIds: packageMenuIdsJson(),
    createTime: '2022-02-22 00:54:00', updateTime: '2025-09-06 20:52:25',
  },
  {
    id: 112, name: '空菜单套餐', status: 1, remark: null,
    menuIds: '[]',
    createTime: '2022-02-23 11:11:11', updateTime: null,
  },
  {
    id: 113, name: '小套餐', status: 1, remark: '小功能扩展',
    menuIds: '[1,2]',
    createTime: '2022-02-24 12:00:00', updateTime: null,
  },
]

/** 直接写一行租户，避免用被测接口准备夹具。 */
export async function insertTenant(db: Db, row: TenantSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO system_tenant
      (id, create_time, update_time, updater, creator, account_count, contact_mobile,
       contact_name, expire_time, name, status, websites, contact_user_id, package_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.createTime ?? '2026-01-01 00:00:00',
      row.updateTime ?? null,
      1,
      1,
      row.accountCount ?? null,
      row.contactMobile ?? null,
      row.contactName ?? null,
      row.expireTime,
      row.name,
      row.status,
      row.websites,
      row.contactUserId ?? null,
      row.packageId ?? null,
    ],
  )
}

/** 直接写一行套餐。 */
export async function insertPackage(db: Db, row: PackageSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO system_tenant_package
      (id, create_time, update_time, updater, creator, name, remark, status, menu_ids)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.createTime ?? '2026-01-01 00:00:00',
      row.updateTime ?? null,
      1,
      1,
      row.name,
      row.remark,
      row.status,
      row.menuIds,
    ],
  )
}

/** 用户行：`contactUser` 的 22 个标量 + 两个字典键都从这里读出来。 */
export interface UserSeedRow {
  readonly id: number
  readonly username: string
  readonly status: number
  readonly userType: number
  readonly nickname?: string | null
  readonly realname?: string | null
  readonly sex?: string | null
  readonly email?: string | null
  readonly mobile?: string | null
  readonly avatar?: string | null
  readonly detailAddress?: string | null
  readonly entryDate?: string | null
  readonly idCard?: string | null
  readonly loginDate?: string | null
  readonly loginIp?: string | null
  readonly nation?: string | null
  readonly nativePlace?: string | null
  readonly remark?: string | null
  readonly tenantId?: number | null
  readonly workNo?: string | null
  readonly createTime?: string
  readonly updateTime?: string | null
}

/**
 * 两行用户。
 *
 * `2` 是 182 真库 `system_users` 的那一行（`tenant-probe47.py` 打出来的字段逐个照抄，
 * 含 `entry_date = 2024-03-04` 这个**只有日期没有时间**的列）；`3` 是「除了必填列
 * 什么都没有」的行，用来证明 `null` 即缺键、以及 `sex` 为 `null` 时
 * `sex_dictText` 也不出现。
 */
export const USER_SEED: readonly UserSeedRow[] = [
  {
    id: 2, username: 'leaf105', status: 1, userType: 2,
    nickname: '测试部门用户', realname: '张三', sex: '1',
    email: 'leaf105@example.test', mobile: '15601691300',
    avatar: 'https://a.test/a.png', detailAddress: '天津北玻 3 号',
    entryDate: '2024-03-04', idCard: '110101199001011234',
    loginDate: '2026-11-20 09:08:07', loginIp: '10.0.0.9',
    nation: '汉族', nativePlace: '天津', remark: '备注',
    tenantId: 2002, workNo: 'W0001',
    createTime: '2026-11-21 21:08:11', updateTime: '2026-11-20 09:08:07',
  },
  {
    id: 3, username: 'bare', status: 0, userType: 1,
    sex: null, nickname: null, realname: null,
    createTime: '2026-01-02 03:04:05', updateTime: null,
  },
]

/** 直接写一行用户（只写本模块用到的列，`password` 恒为 `null`）。 */
export async function insertUser(db: Db, row: UserSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO system_users
      (id, create_time, update_time, updater, creator, tenant_id, remark, status, username,
       password, nickname, email, mobile, sex, avatar, login_ip, login_date, current_area_id,
       detail_address, entry_date, id_card, nation, native_place, realname, work_no, user_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.createTime ?? '2026-01-01 00:00:00',
      row.updateTime ?? null,
      1, 1,
      row.tenantId ?? null,
      row.remark ?? null,
      row.status,
      row.username,
      null,
      row.nickname ?? null,
      row.email ?? null,
      row.mobile ?? null,
      row.sex ?? null,
      row.avatar ?? null,
      row.loginIp ?? null,
      row.loginDate ?? null,
      null,
      row.detailAddress ?? null,
      row.entryDate ?? null,
      row.idCard ?? null,
      row.nation ?? null,
      row.nativePlace ?? null,
      row.realname ?? null,
      row.workNo ?? null,
      row.userType,
    ],
  )
}

/** 写一行字典数据（`deleted = 0`；要测逻辑删除时用例自己 `UPDATE`）。 */
export async function insertDictData(
  db: Db,
  id: number,
  dictType: string,
  label: string,
  value: string,
): Promise<void> {
  await query(
    db,
    `INSERT INTO system_dict_data
      (id, create_time, dict_type, label, value, sort, status, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    [id, '2026-01-01 00:00:00', dictType, label, value, 1, 1],
  )
}

/**
 * `common_status` 的两行（`V20260926_120003__dictionary_seed.sql` 逐字）。
 *
 * `system_user_sex` **不插**：真库里就是 0 行，见文件头。
 */
export async function seedCommonStatus(db: Db): Promise<void> {
  await insertDictData(db, 8100000000000, 'common_status', '关闭', '0')
  await insertDictData(db, 8100000000001, 'common_status', '开启', '1')
}

/** 三行租户 + 三行套餐 + 两行用户 + 两行状态字典。 */
export async function seedTenantDatabase(db: Db): Promise<void> {
  for (const row of TENANT_SEED) {
    await insertTenant(db, row)
  }
  for (const row of PACKAGE_SEED) {
    await insertPackage(db, row)
  }
  for (const row of USER_SEED) {
    await insertUser(db, row)
  }
  await seedCommonStatus(db)
}

// ---------------------------------------------------------------------------
// 写侧夹具：角色 / 部门 / 岗位 / 菜单 / 四张边表 / 区域 / 契约
// ---------------------------------------------------------------------------

/**
 * `MODEL:tenant` / `MODEL:tenantPackage` 的**真契约快照**。
 *
 * 从 Flyway 迁移里读原 JSON，而不是在测试里手写属性表：`required` /
 * `createWritable` 抄错一位的后果是「测试全绿、真库 400」。契约一变测试就跟着变。
 */
const TENANT_CONTRACT_MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../lib/system/tenant/src/main/resources/db/migration'
    + '/R__lowcode_runtime_contract_lib_biz_system_tenant.sql',
)

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文。 */
export function lowcodeContractJsonOf(contractKey: string): string {
  const sql = readFileSync(TENANT_CONTRACT_MIGRATION, 'utf8')
  const marker = `('${contractKey}',`
  const tupleStart = sql.indexOf(marker)
  if (tupleStart < 0) {
    throw new Error(`迁移里找不到契约 ${contractKey}`)
  }
  const open = sql.indexOf('$lowcode$', tupleStart)
  if (open < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 不是 dollar-quoted 串`)
  }
  const close = sql.indexOf('$lowcode$', open + '$lowcode$'.length)
  if (close < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 没有闭合`)
  }
  return sql.slice(open + '$lowcode$'.length, close)
}

/** 写入一行契约（`target_module` 取真迁移里的 `:lib:system:tenant`）。 */
export async function insertTenantContract(
  db: Db,
  contractKey = 'MODEL:tenant',
): Promise<void> {
  await query(
    db,
    `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
     VALUES (?, ?, ?, NULL)`,
    [contractKey, ':lib:system:tenant', lowcodeContractJsonOf(contractKey)],
  )
}

/**
 * 写侧夹具的种子：一行角色、三个部门、一个岗位、两个菜单。
 *
 * 编号照抄 182 真库（`wt_dept_cmp`）的在用行 —— `role 2` / `dept 100/103` /
 * 菜单 `2`（`menu 2` 是 `system_user_role` 与 `role_menu_mapping` 都指向的那一行）。
 * 断言里的数字因此与探针同一个口径。
 */
export async function seedWriteDatabase(db: Db): Promise<void> {
  await seedTenantDatabase(db)
  await insertTenantContract(db, 'MODEL:tenant')
  await insertTenantContract(db, 'MODEL:tenantPackage')
  await query(
    db,
    `INSERT INTO system_role
      (id, create_time, update_time, updater, creator, code, sort, name, tenant_id, remark,
       status, type, data_scope, data_scope_dept_ids)
     VALUES (2, '2021-01-05 17:03:48', '2020-01-01 00:00:00', NULL, NULL, 'role2', 1, 'ROLE2',
       2002, NULL, 0, 2, 1, NULL)`,
  )
  await query(
    db,
    `INSERT INTO system_dept
      (id, create_time, update_time, updater, creator, name, tenant_id, sort, parent_id, status,
       leaf_flag, leader_user_id, phone, email)
     VALUES (100, '2021-01-05 17:03:47', '2020-01-01 00:00:00', NULL, NULL, 'D100', 2002, 1, NULL,
       0, 0, NULL, NULL, NULL),
            (103, '2021-01-05 17:03:47', '2020-01-01 00:00:00', NULL, NULL, 'D103', 2002, 2, 100,
       0, 1, 3, NULL, NULL),
            (104, '2021-01-05 17:03:47', '2020-01-01 00:00:00', NULL, NULL, 'D104', 2002, 3, 100,
       0, 1, NULL, NULL, NULL)`,
  )
  await query(
    db,
    `INSERT INTO system_post
      (id, create_time, update_time, updater, creator, code, name, remark, sort, status)
     VALUES (1, '2021-01-05 17:03:47', '2020-01-01 00:00:00', NULL, NULL, 'post1', 'P1', NULL, 1, 0)`,
  )
  await query(
    db,
    `INSERT INTO system_menu
      (id, create_time, update_time, updater, creator, always_show, component, component_name, icon,
       keep_alive, name, path, permission, sort, status, type, visible, parent_id)
     VALUES (2, '2021-01-05 17:03:48', '2020-01-01 00:00:00', NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, 'M2', NULL, NULL, 1, 0, 2, NULL, NULL),
            (3, '2021-01-05 17:03:48', '2020-01-01 00:00:00', NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, 'M3', NULL, NULL, 2, 0, 2, NULL, NULL)`,
  )
  await query(db, 'INSERT INTO system_user_role (user_id, role_id) VALUES (2, 2)')
  await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (2, 2)')
}

/** 一张边表里的编号（升序）；断言「哪些边真的写了」用。 */
export async function edgeIdsOf(
  db: Db,
  table: 'system_user_role' | 'system_user_dept' | 'system_user_post' | 'role_menu_mapping',
  ownerColumn: 'user_id' | 'role_id',
  ownerId: number,
  targetColumn: 'role_id' | 'dept_id' | 'post_id' | 'menu_id',
): Promise<readonly number[]> {
  const result = await query<{ id: unknown }>(db,
    `SELECT ${targetColumn} AS id FROM ${table} WHERE ${ownerColumn} = ? ORDER BY ${targetColumn}`,
    [ownerId],
  )
  return result.rows.map((row) => Number(row.id))
}

/** 某行的原始列（断言「落库到底是什么」用，不经过被测代码）。 */
export async function tenantRow(
  db: Db,
  id: number,
): Promise<Record<string, unknown> | null> {
  const result = await query<Record<string, unknown>>(db,
    'SELECT * FROM system_tenant WHERE id = ?',
    [id],
  )
  return result.rows[0] ?? null
}
