import type { Db } from '@zjarlin/tgm-ext/backend'
import { openTestDatabase, query, type TestDatabase } from './grm.ts'

/**
 * 用户读侧用的真 sql.js 夹具。
 *
 * 十三张表：`system_users` / `system_dept` / `system_role` / `system_post` /
 * 三张边表（`system_user_dept` / `system_user_role` / `system_user_post`）+
 * 字典表 + `system_area`，以及写侧 `delete` 的**反向引用检查**要扫的四张
 * （`system_dict_type` / `system_menu` / `infra_config`，与 `system_dict_data`
 * 的 `creator` / `updater` 两列）。
 *
 * 后四张是**写侧**才需要的：`assertUsersDeletable` 按 `REFERENCING_COLUMNS`
 * 逐表逐列查一遍，缺一张表在 sql.js 上是 `no such column` / `no such table` ——
 * 而真库（182 `wt_user_probe`）里这八张表的十六个列全在。只建读侧要的列会让
 * 「删一个干净用户」在夹具里炸掉，看起来像复刻错了引用清单。
 *
 * ## 为什么单独一份而不复用 `support/dept.ts`
 *
 * 那份只建了 `system_users` / `system_dept` / 三张边表 / 契约表 / 字典表 ——
 * 没有 `system_role` / `system_post` / `system_area`，而用户读侧四类关联
 * （`depts` / `roles` / `posts` / `currentArea`）全都要。把三张表塞进那份会让
 * 部门用例撞 `duplicate table`（那份文件头已经解释过同一个坑）。
 *
 * ## 数据逐字照抄 182 真库（`wt_user_probe`，2026-11-24）
 *
 * 断言里的 `139 行` / 6 个 `deptIds` 顺序 / `deptName` 的 `", "` 分隔符都是
 * 从真库取回来的，自造夹具等于换一套期望值。取不到的少数列（`system_area` 的
 * 两个时间戳）留空 —— 真库里有，sqlite 基线没有，两条分支都要能跑。
 *
 * ## 只灌**读侧需要的 8 行用户**，不是 148 行
 *
 * 全量灌进来会让 `simple-list` 的断言变成「一行行抄 139 条」。这里挑的形状覆盖
 * 全部读侧边界：
 *
 * | 用户 | 覆盖 |
 * | --- | --- |
 * | `1` admin | 三个关联全空 → `deptName: ""`、`depts/roles/posts: []` |
 * | `2125187632598831104` | 三个部门 + 一个岗位，`deptIds` 顺序 ≠ 边表序 |
 * | `2125191568940552192` | 两个部门（104,105），全量路径的顺序**反过来** |
 * | `2125184658887626752` | `sex='1'` + `currentArea` 有值 + 全部标量都填了 |
 * | `2125184657297985536` | `currentAreaId` 是**悬挂 id**（99999）→ 回 `null` |
 * | `2125210967978233856` | `status = 0`（不在 `simple-list` 里） |
 * | `2125190299664470016` | `sex = 'zzz'`（字典查不到 → `sex_dictText` 缺键） |
 * | `888001` | `tenant_id = 2001`（租户过滤的另一半） |
 */
const SCHEMA = `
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
CREATE TABLE system_role (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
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
  data_scope_dept_ids TEXT
);
CREATE TABLE system_post (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  sort INTEGER,
  name TEXT,
  remark TEXT,
  status INTEGER NOT NULL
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
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
  creator INTEGER, updater INTEGER,
  -- 两列只有 Excel 那条路用（按 status = 1 过滤 + sort asc, id asc 排序）。
  -- 读侧走的是另一套（静态目录 ∪ deleted = 0），所以两列留成可空。
  sort INTEGER, status INTEGER
);
CREATE TABLE system_area (
  id INTEGER PRIMARY KEY, name TEXT, type INTEGER NOT NULL, parent_id INTEGER,
  create_time TEXT, update_time TEXT, creator INTEGER, updater INTEGER
);
CREATE TABLE system_dict_type (
  id INTEGER PRIMARY KEY, creator INTEGER, updater INTEGER
);
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY, creator INTEGER, updater INTEGER
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT,
  contract_config TEXT
);
CREATE TABLE infra_config (
  id INTEGER PRIMARY KEY, creator INTEGER, updater INTEGER,
  -- SystemConfig 的三列（key 落库是 config_key，本仓唯一的列名例外）。
  -- 两列可空：insertReferenceRows() 只灌 id（反向引用检查用）。
  config_key TEXT, value TEXT
);
`

/** 纯内存 sql.js 连接（不挂 `location`），并建好上面九张表。 */
export async function openUserSqlite(): Promise<UserDatabase> {
  return await openTestDatabase(SCHEMA)
}

/** 一行 `system_users` 的完整插入形状（`null` = 写 NULL）。 */
export interface UserSeedRow {
  readonly id: number
  readonly username: string
  readonly status: number
  readonly userType: number
  readonly tenantId?: number
  readonly createTime?: string
  readonly updateTime?: string | null
  readonly password?: string | null
  readonly nickname?: string | null
  readonly realname?: string | null
  readonly sex?: string | null
  readonly email?: string | null
  readonly mobile?: string | null
  readonly avatar?: string | null
  readonly loginIp?: string | null
  readonly loginDate?: string | null
  readonly currentAreaId?: number | null
  readonly detailAddress?: string | null
  readonly entryDate?: string | null
  readonly idCard?: string | null
  readonly nation?: string | null
  readonly nativePlace?: string | null
  readonly remark?: string | null
  readonly workNo?: string | null
}

/** 直接写一行用户（不走被测接口，避免用例依赖写侧）。 */
export async function insertUser(db: Db, row: UserSeedRow): Promise<void> {
  await query(db,
    `INSERT INTO system_users
      (create_time, update_time, id, updater, creator, tenant_id, remark, status, username,
       password, nickname, dept_id, email, mobile, sex, avatar, login_ip, login_date,
       current_area_id, detail_address, entry_date, id_card, nation, native_place,
       realname, work_no, user_type)
      VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.createTime ?? '2026-11-24 11:08:00',
      row.updateTime === undefined ? '2026-11-24 11:55:28' : row.updateTime,
      row.id,
      row.tenantId ?? 2002,
      row.remark ?? null,
      row.status,
      row.username,
      row.password ?? null,
      row.nickname ?? null,
      row.email ?? null,
      row.mobile ?? null,
      row.sex ?? null,
      row.avatar ?? null,
      row.loginIp ?? null,
      row.loginDate ?? null,
      row.currentAreaId ?? null,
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

/** 一行 `system_dept`（只有读侧用到的十二列）。 */
export interface DeptSeedRow {
  readonly id: number
  readonly name: string | null
  readonly parentId: number | null
  readonly sort: number | null
  readonly status: number
  readonly leafFlag: boolean
  readonly email?: string | null
  readonly phone?: string | null
  readonly tenantId?: number
  readonly createTime?: string
  readonly updateTime?: string | null
}

export async function insertDept(db: Db, row: DeptSeedRow): Promise<void> {
  await query(db,
    `INSERT INTO system_dept
      (create_time, update_time, id, updater, creator, name, tenant_id, sort,
       parent_id, status, leader_user_id, phone, email, leaf_flag)
      VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    [
      row.createTime ?? '2021-01-05 17:03:47',
      row.updateTime === undefined ? '2022-05-16 20:25:15' : row.updateTime,
      row.id,
      row.name,
      row.tenantId ?? 2002,
      row.sort,
      row.parentId,
      row.status,
      row.phone ?? '15888888888',
      row.email ?? 'ry@qq.com',
      Number(row.leafFlag),
    ],
  )
}

/** 一行 `system_role`。 */
export interface RoleSeedRow {
  readonly id: number
  readonly code: string
  readonly status: number
  readonly dataScope?: number | null
  readonly name?: string | null
  readonly remark?: string | null
  readonly dataScopeDeptIds?: string | null
  readonly sort?: number | null
  readonly type?: number | null
  readonly tenantId?: number
  readonly createTime?: string
  readonly updateTime?: string
}

export async function insertRole(db: Db, row: RoleSeedRow): Promise<void> {
  await query(db,
    `INSERT INTO system_role
      (create_time, update_time, id, updater, creator, code, sort, name, tenant_id,
       remark, status, type, data_scope, data_scope_dept_ids)
      VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.createTime ?? '2021-01-05 17:03:48',
      row.updateTime ?? '2022-02-22 05:08:21',
      row.id,
      row.code,
      row.sort ?? 1,
      row.name ?? null,
      row.tenantId ?? 2002,
      row.remark ?? null,
      row.status,
      row.type ?? null,
      row.dataScope ?? null,
      row.dataScopeDeptIds ?? null,
    ],
  )
}

/** 一行 `system_post`。 */
export interface PostSeedRow {
  readonly id: number
  readonly code: string
  readonly status: number
  readonly name?: string | null
  readonly remark?: string | null
  readonly sort?: number | null
  readonly createTime?: string
  readonly updateTime?: string
}

export async function insertPost(db: Db, row: PostSeedRow): Promise<void> {
  await query(db,
    `INSERT INTO system_post
      (create_time, update_time, id, updater, creator, code, name, remark, sort, status)
      VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?)`,
    [
      row.createTime ?? '2021-01-05 17:03:48',
      row.updateTime ?? '2023-11-15 09:18:20',
      row.id,
      row.code,
      row.name ?? null,
      row.remark ?? null,
      row.sort ?? null,
      row.status,
    ],
  )
}

/** 三张边表各一个写入口（复合主键，没有模型）。 */
export async function insertUserDept(db: Db, userId: number, deptId: number): Promise<void> {
  await query(db, 'INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)', [userId, deptId])
}

export async function insertUserRole(db: Db, userId: number, roleId: number): Promise<void> {
  await query(db, 'INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [userId, roleId])
}

export async function insertUserPost(db: Db, userId: number, postId: number): Promise<void> {
  await query(db, 'INSERT INTO system_user_post (user_id, post_id) VALUES (?, ?)', [userId, postId])
}

/** 字典行（`common_status` 的 0/1 与 `system_user_sex` 的 1；`2=女` 走静态目录）。 */
export async function insertDictionaries(db: Db): Promise<void> {
  await query(db,
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted, sort, status) VALUES (?, ?, ?, ?, 0, ?, ?)',
    [8100000000000, 'common_status', '关闭', '0', 2, 1],
  )
  await query(db,
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted, sort, status) VALUES (?, ?, ?, ?, 0, ?, ?)',
    [8100000000001, 'common_status', '开启', '1', 1, 1],
  )
  await query(db,
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted, sort, status) VALUES (?, ?, ?, ?, 0, ?, ?)',
    // 真库这一行的 `status` 是 **0**（停用），所以 Excel 那条路（过滤 `status = 1`）
    // 看不到它 —— 于是模板里「性别」**没有下拉**、导出里 `sex = '1'` 翻不成「男」。
    // 这是 JVM 的既成行为（`CrudExcelDictionaryImpl`），不是夹具的疏漏。
    [8100000000002, 'system_user_sex', '男', '1', 1, 0],
  )
}

/**
 * 一行 `infra_config`（`system.user.init-password` 那条系统参数）。
 *
 * 只有 Excel 导入用它：`SystemUserExcelImpl.import` 的第一句就是读它，
 * 空 → 业务码 `1002003009 初始密码不能为空`。真库（`wt_user_probe`）里是 `123456`。
 */
export async function insertConfig(
  db: Db,
  row: { readonly id: number; readonly key: string; readonly value: string },
): Promise<void> {
  await query(db,
    'INSERT INTO infra_config (id, config_key, value) VALUES (?, ?, ?)',
    [row.id, row.key, row.value],
  )
}

/**
 * 三张「只被 `delete` 的反向引用检查扫到」的表各灌一行（`id = 1`）。
 *
 * 它们没有别的用途：`assertUsersDeletable` 会逐表逐列查一遍，空表会让
 * 「反向引用」那条用例的 `UPDATE … WHERE id = 1` 命中 0 行、于是静默通过。
 * 一行就够 —— 断言的是「命中即 500」，不是这些表的语义。
 */
export async function insertReferenceRows(db: Db): Promise<void> {
  await query(db, 'INSERT INTO system_menu (id) VALUES (1)')
  await query(db, 'INSERT INTO system_dict_type (id) VALUES (1)')
  await query(db, 'INSERT INTO infra_config (id) VALUES (1)')
}

/** 一行 `system_area`；`withTimestamps = false` 时两个时间戳写 NULL（模拟只有四列的库）。 */
export async function insertArea(
  db: Db,
  row: { readonly id: number; readonly name: string; readonly type: number; readonly parentId?: number | null },
  withTimestamps = true,
): Promise<void> {
  await query(db,
    'INSERT INTO system_area (id, name, type, parent_id, create_time, update_time) VALUES (?, ?, ?, ?, ?, ?)',
    [
      row.id,
      row.name,
      row.type,
      row.parentId ?? 0,
      withTimestamps ? '2021-01-01 00:00:00' : null,
      withTimestamps ? '2021-01-01 00:00:00' : null,
    ],
  )
}

/**
 * 灌满整个夹具：4 个部门 + 4 个角色 + 1 个岗位 + 8 个用户 + 边 + 字典 + 地区。
 *
 * 顺序有讲究：字典先灌（`status_dictText` 靠它），边在用户之后（外键无约束，
 * 但语义上先有行更有意义）。
 */
export async function seedUserDatabase(db: Db): Promise<void> {
  await insertDictionaries(db)
  await insertReferenceRows(db)
  // 初始密码那条系统参数（Excel 导入要用）。真库值是 `123456`。
  await insertConfig(db, { id: 9000000000001, key: 'system.user.init-password', value: '123456' })

  // 部门：101 → 103/104/105 的那棵树（与真库一致，`101.parent_id = 100`）。
  await insertDept(db, { id: 100, name: '深圳总公司', parentId: 0, sort: 0, status: 1, leafFlag: false })
  await insertDept(db, { id: 101, name: '深圳总公司', parentId: 100, sort: 1, status: 1, leafFlag: false })
  await insertDept(db, { id: 103, name: '研发部门', parentId: 101, sort: 1, status: 1, leafFlag: true })
  await insertDept(db, { id: 104, name: '市场部门', parentId: 101, sort: 2, status: 1, leafFlag: true })
  await insertDept(db, { id: 105, name: '测试部门', parentId: 101, sort: 3, status: 1, leafFlag: true, email: '' })

  // 角色：`super_admin` 有 `data_scope_dept_ids`，`common` 没有。
  await insertRole(db, {
    id: 1, code: 'super_admin', status: 1, dataScope: 1, name: '超级管理员', remark: '超级管理员',
    sort: 1, type: 1, dataScopeDeptIds: '[100,101,103,104,105,106,107,108]',
  })
  await insertRole(db, { id: 2, code: 'common', status: 1, dataScope: 2, name: '普通角色', sort: 2, type: 2 })

  // 岗位：一个停用的（`sort = 2`，`status = 0`）。
  await insertPost(db, { id: 2, code: 'se', name: '项目经理', remark: 'PM2', sort: 2, status: 0 })

  // 地区：`1` 有值（`flat02` / `as01` 用到），`99999` **故意不存在**（悬挂 id）。
  await insertArea(db, { id: 1, name: '中国', type: 1 })

  await insertUser(db, { id: 1, username: 'admin', status: 1, userType: 2, nickname: '管理员', sex: '0', remark: null })
  await insertUser(db, {
    id: 2125187632598831104, username: 'multi01', status: 1, userType: 2,
  })
  await insertUser(db, { id: 2125191568940552192, username: 'multi02', status: 1, userType: 2 })
  await insertUser(db, {
    id: 2125184658887626752, username: 'flat02', status: 1, userType: 1,
    avatar: 'https://a.test/x.png', detailAddress: '深圳市南山区', email: 'flat02@test.com',
    entryDate: '2020-03-04', idCard: '110101199003041234', loginDate: '2026-11-24 10:00:00',
    loginIp: '10.0.0.1', mobile: '13900002222', nation: '汉族', nativePlace: '广东',
    nickname: '昵称', realname: '真名', remark: '备注', sex: '1',
    currentAreaId: 1, workNo: 'W0001',
  })
  await insertUser(db, {
    id: 2125184657297985536, username: 'flat01', status: 1, userType: 1, currentAreaId: 99999,
  })
  await insertUser(db, { id: 2125210967978233856, username: 'wt10', status: 0, userType: 2 })
  await insertUser(db, { id: 2125190299664470016, username: 'zz910', status: 1, userType: 2, sex: 'zzz' })
  await insertUser(db, { id: 888001, username: 'othertenant', status: 1, userType: 2, tenantId: 2001 })

  // 边：顺序按真库 ctid（101, 105, 103）—— 读侧**不排序**，所以断言按多重集。
  await insertUserDept(db, 2125187632598831104, 101)
  await insertUserDept(db, 2125187632598831104, 105)
  await insertUserDept(db, 2125187632598831104, 103)
  await insertUserRole(db, 2125187632598831104, 1)
  await insertUserRole(db, 2125187632598831104, 2)
  await insertUserPost(db, 2125187632598831104, 2)

  await insertUserDept(db, 2125191568940552192, 104)
  await insertUserDept(db, 2125191568940552192, 105)

  await insertUserDept(db, 2125184657297985536, 101)
  await insertUserDept(db, 2125184657297985536, 103)

  await insertUserDept(db, 2125184658887626752, 101)
  await insertUserRole(db, 2125184658887626752, 1)
}

/** 本夹具的句柄：`{ db, dispose() }`，与 {@link TestDatabase} 同形。 */
export type UserDatabase = TestDatabase
