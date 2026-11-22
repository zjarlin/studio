import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'

/**
 * 部门读侧用的真 sql.js 夹具。
 *
 * 单独一个文件而不是并进 `support/database.ts`：那份 SCHEMA 是「菜单目录同步」的
 * 三张表，`menu-read.test.ts` 又自己建了一张最小的 `system_dict_data` —— 把
 * `system_dict_data` 提到共享 SCHEMA 里会让那份用例撞上 duplicate table。
 * 两份 schema 各管一摊，谁改谁跑自己那一份测试。
 *
 * 列集合逐字对齐 PostgreSQL 真库（`\d system_dept` / `\d system_users`），
 * 表里的行也**逐字照抄 182 真库的 12 行部门 + 1 行 admin**：这样断言里的
 * `10 行` / `9 行` 与 JVM 探针上的数字是同一个口径，不需要在测试里另造一套
 * 期望值 —— 两套期望值是「测试全绿但线上分叉」的经典来源。
 */
const SCHEMA = `
CREATE TABLE system_dept (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
  updater INTEGER,
  creator INTEGER,
  name TEXT,
  tenant_id INTEGER,
  sort INTEGER,
  parent_id INTEGER,
  status INTEGER NOT NULL,
  leader_user_id INTEGER,
  phone TEXT,
  email TEXT,
  leaf_flag INTEGER NOT NULL
);
CREATE TABLE system_users (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  remark TEXT,
  status INTEGER NOT NULL,
  username TEXT NOT NULL,
  password TEXT,
  nickname TEXT,
  dept_id INTEGER,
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
  user_type INTEGER NOT NULL
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT,
  contract_config TEXT
);
CREATE TABLE system_user_dept (
  user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id)
);
CREATE TABLE system_user_role (
  user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id)
);
CREATE TABLE system_user_post (
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (user_id, post_id)
);
`

/** 纯内存 sql.js 连接（不挂 `location`），并建好三张表。 */
export async function openDeptSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里的第一条语句，其余静默丢弃。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  // **实体元数据必须先于任何读注册**：读侧（`role-read` / `dept-read` / `menu-read`）
  // 走 `db.manager()` + `Repository`，没注册时报 `No metadata for "SystemRole"`。
  // 生产宿主在 `createApp()` 里做同一件事（`options.db.setEntities([...SYSTEM_ENTITIES])`）。
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/** 写一行 `common_status` 标签；编号照抄迁移脚本 `V20260926_120003`。 */
export async function insertStatusLabel(
  db: DbConnection,
  id: string,
  value: string,
  label: string,
): Promise<void> {
  await db.query(
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted) VALUES (?, ?, ?, ?, 0)',
    [id, 'common_status', label, value],
  )
}

/** 真实种子里的两行（`0=关闭 / 1=开启`）。 */
export async function insertCommonStatus(db: DbConnection): Promise<void> {
  await insertStatusLabel(db, '8100000000000', '0', '关闭')
  await insertStatusLabel(db, '8100000000001', '1', '开启')
}

/**
 * 182 真库 `system_dept` 的 12 行。
 *
 * `parentId` / `leaderUserId` 用 `0` 与 `null` 分别覆盖两条边界：
 * - `100.parent_id = 0`：没有一个 id 为 0 的行 → `list` 上 `parent` 键缺失、
 *   `parentId: null`，而 `tree` 上 `parent: "0"`、`parentId: "0"`；
 * - `100/103/107/112.leader_user_id = 1`：负责人联表要能取到 admin 那 7 个键；
 * - `112/113.email = NULL`：`email` / `phone` 键整个消失。
 */
export interface DeptSeedRow {
  readonly id: number
  readonly name: string | null
  readonly parentId: number | null
  readonly leaderUserId?: number | null
  readonly sort: number | null
  readonly status: number
  readonly leafFlag: boolean
  readonly email: string | null
  readonly phone: string | null
  readonly createTime: string
  readonly updateTime: string | null
  readonly updater?: number | null
  readonly tenantId?: number
}

const SEED_EMAIL = 'ry@qq.com'
const SEED_PHONE = '15888888888'
const SEED_CREATE_TIME = '2021-01-05 17:03:47'
const SEED_UPDATE_TIME = '2026-11-13 19:54:00.004693'

export const DEPT_SEED: readonly DeptSeedRow[] = [
  {
    id: 100, name: '水处理厂', parentId: 0, leaderUserId: 1, sort: 0, status: 1, leafFlag: false,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2025-03-29 15:47:53',
  },
  {
    id: 101, name: '深圳总公司', parentId: 100, sort: 1, status: 1, leafFlag: false,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: SEED_UPDATE_TIME,
  },
  {
    id: 102, name: '长沙分公司', parentId: 100, sort: 2, status: 1, leafFlag: false,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2021-12-15 05:01:40',
  },
  {
    id: 103, name: '研发部门', parentId: 101, leaderUserId: 1, sort: 1, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2024-10-02 10:22:03',
  },
  {
    id: 104, name: '市场部门', parentId: 101, sort: 2, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2021-12-15 05:01:38',
  },
  {
    id: 105, name: '测试部门', parentId: 101, sort: 3, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2022-05-16 20:25:15',
  },
  {
    id: 106, name: '财务部门', parentId: 101, updater: 103, sort: 4, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: SEED_UPDATE_TIME,
  },
  {
    id: 107, name: '运维部门', parentId: 101, leaderUserId: 1, sort: 5, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2023-12-02 09:28:22',
  },
  {
    id: 108, name: '市场部门', parentId: 102, sort: 1, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2022-02-16 08:35:45',
  },
  {
    id: 109, name: '财务部门', parentId: 102, sort: 2, status: 1, leafFlag: true,
    email: SEED_EMAIL, phone: SEED_PHONE, createTime: SEED_CREATE_TIME, updateTime: '2021-12-15 05:01:29',
  },
  {
    id: 112, name: '产品部门', parentId: 101, leaderUserId: 1, sort: 100, status: 0, leafFlag: true,
    email: null, phone: null, createTime: '2023-12-02 09:45:13', updateTime: '2023-12-02 09:45:31',
  },
  {
    id: 113, name: '支持部门', parentId: 102, sort: 3, status: 0, leafFlag: true,
    email: null, phone: null, createTime: '2023-12-02 09:47:38', updateTime: SEED_UPDATE_TIME,
  },
]

/** 直接写一行部门，避免用被测接口准备夹具。 */
export async function insertDept(db: DbConnection, row: DeptSeedRow): Promise<void> {
  await db.query(
    `INSERT INTO system_dept
      (create_time, update_time, id, updater, creator, name, tenant_id, sort,
       parent_id, status, leader_user_id, phone, email, leaf_flag)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.createTime,
      row.updateTime,
      row.id,
      row.updater ?? 1,
      1,
      row.name,
      row.tenantId ?? 2002,
      row.sort,
      row.parentId,
      row.status,
      row.leaderUserId ?? null,
      row.phone,
      row.email,
      Number(row.leafFlag),
    ],
  )
}

/** 写入 182 真库那 12 行部门。 */
export async function insertDeptSeed(db: DbConnection): Promise<void> {
  for (const row of DEPT_SEED) {
    await insertDept(db, row)
  }
}

/**
 * 182 真库唯一的用户 `admin`。
 *
 * `realname` / `email` / `mobile` / `sex` / `avatar` 全为 `null`，所以部门响应里的
 * `personInCharge` 只有 7 个键 —— 这条不是「测试夹具偷懒」，真实库里就是这样，
 * 换成一个字段填满的假用户会让「null 即缺键」这条纪律失去覆盖。
 */
export async function insertAdminUser(db: DbConnection): Promise<void> {
  await db.query(
    `INSERT INTO system_users
      (create_time, update_time, id, updater, creator, tenant_id, remark, status, username,
       password, nickname, dept_id, email, mobile, sex, avatar, login_ip, login_date,
       current_area_id, detail_address, entry_date, id_card, nation, native_place,
       realname, work_no, user_type)
      VALUES (?, ?, ?, NULL, NULL, 2002, NULL, 1, 'admin',
       NULL, '管理员', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 2)`,
    ['2026-10-30 07:44:55', '2026-11-11 06:00:45', 1],
  )
}

/** 一次建好 12 行部门 + 1 行 admin + 两行字典标签。 */
export async function seedDeptDatabase(db: DbConnection): Promise<void> {
  await insertCommonStatus(db)
  await insertDeptSeed(db)
  await insertAdminUser(db)
}

/** 一行普通用户（非 admin）：级联删除的另一半。 */
export async function insertUser(
  db: DbConnection,
  row: { readonly id: number; readonly username: string; readonly tenantId?: number },
): Promise<void> {
  await db.query(
    `INSERT INTO system_users
      (create_time, update_time, id, updater, creator, tenant_id, remark, status, username,
       password, nickname, dept_id, email, mobile, sex, avatar, login_ip, login_date,
       current_area_id, detail_address, entry_date, id_card, nation, native_place,
       realname, work_no, user_type)
      VALUES (?, ?, ?, NULL, NULL, ?, NULL, 1, ?,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 2)`,
    ['2026-10-30 07:44:55', '2026-11-11 06:00:45', row.id, row.tenantId ?? 2002, row.username],
  )
}

/** 一行 `system_user_dept`：`delete` 的级联删用户靠这张表认人。 */
export async function insertUserDept(
  db: DbConnection,
  userId: number,
  deptId: number,
): Promise<void> {
  await db.query('INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)', [userId, deptId])
}
