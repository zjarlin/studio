import type { Db } from '@zjarlin/tgm-ext/backend'
import { openTestDatabase, query, type TestDatabase } from './grm.ts'

/**
 * `/system/permission` 五条端点的真 sql.js 夹具。
 *
 * 只建四张表（`system_role` / `system_users` / `role_menu_mapping` /
 * `system_user_role`）—— 这五条端点碰的正好是这些，多建一张表就多一处
 * 与真库漂移的机会。
 *
 * ## 与 `support/role.ts` 分开的原因
 *
 * 那一份的 `system_role` 是照抄读侧用例的形状（4 行、`155` 带 8 个 dept 编号、
 * `3` 零授权），而本文件要的是**授权边表**的形状：`role 2` 的 204 条与
 * `role 155` 的 37 条（含跨桶大编号 `9000000000020/21`）、同桶碰撞对
 * （`65537/1/131073`、`16/32`）、以及一个孤儿授权（指向不存在的菜单）。
 *
 * 把两者塞进同一个夹具会让读侧每个用例多付 241 行插入的代价，而它们证明的
 * 是不同的事实。所以这里是一份独立夹具，数据逐字照抄 182 真库的**相关切片**。
 */
const SCHEMA = `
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
CREATE TABLE role_menu_mapping (
  role_id INTEGER NOT NULL,
  menu_id INTEGER NOT NULL,
  PRIMARY KEY (role_id, menu_id)
);
CREATE TABLE system_user_role (
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
);
`

export async function openPermissionSqlite(): Promise<PermissionDatabase> {
  return await openTestDatabase(SCHEMA)
}

export type PermissionDatabase = TestDatabase

/** `system_role` 的 4 行（182 的 id / code / tenant 原样）。 */
export const PERMISSION_ROLES: readonly (readonly [number, string, number])[] = [
  [1, 'super_admin', 2002],
  [2, 'common', 2002],
  [3, 'crm_admin', 2002],
  [155, 'test-dp', 2002],
]

/** `system_users` 的三行：`1`（admin）、`5`（有角色 3）、`7`（零角色）。 */
export const PERMISSION_USERS: readonly (readonly [number, string, number])[] = [
  [1, 'admin', 2002],
  [5, 'nx01', 2002],
  [7, 'nx02', 2002],
]

/**
 * `role 155` 的 37 条授权 —— **堆顺序**照抄 182（`role_menu_mapping` 的物理序）。
 *
 * 这个顺序是「读侧按 `HashSet` 序返回」的**输入**，不是输出。抄成堆顺序而不是
 * JVM 的响应序，是因为写侧也要用同一份插入序才叫对拍：真实库里那 37 行的
 * 物理顺序就是这一串（`select menu_id from role_menu_mapping where role_id=155`
 * 在 PG 上的原样输出）。
 */
export const ROLE_155_MENUS_PHYS = [
  '4000', '4032', '4033', '4034', '4035', '4036', '4037', '4038', '4039', '4040', '4041', '4042',
  '4043', '4044', '4045', '4050', '4001', '4002', '4003', '4004', '4005', '4006', '4007', '4008',
  '4009', '4010', '4011', '4012', '4013', '4014', '4015', '4016', '4017', '4018', '9000000000020', '9000000000021',
  '4031',
]

/**
 * JVM 对 `list-role-menus?roleId=155` 的**逐字节**响应内容（2026-12-07 实测）。
 *
 * 抄成常量而不是 `javaHashSetOrder(ROLE_155_MENUS_PHYS)`，是为了让断言
 * **独立于被测函数**：那边也用同一份算法时，「算法错了」在用例里看不出来。
 * `role-read.ts` 文件头坑 3 记的是同一件事。
 */
export const ROLE_155_MENUS_JVM_ORDER: readonly string[] = [
  '4032', '4033', '4034', '4035', '4036', '4037', '4038', '4039', '4040', '4041',
  '4042', '4043', '4044', '4045', '4050', '4000', '4001', '4002', '4003', '4004',
  '4005', '4006', '4007', '4008', '4009', '4010', '4011', '4012', '4013', '4014',
  '4015', '4016', '4017', '4018', '9000000000020', '9000000000021', '4031',
]

/**
 * `role 2` 的 204 条授权，同样按 182 的堆顺序。
 *
 * 204 条 > 装载因子边界（16 → 512 容量，因为 `204 > 192` 要连翻两次），而且是
 * 唯一一组带**同桶碰撞**的实测样本：`2083` 与 `1059` 扩散后落同一桶，
 * 响应里是 `2083,1059`（按插入序）而菜单堆序给出的是 `1059,2083`。
 * 少了这一组，「桶内按插入序」这条判据在真数据上就没有证据。
 */
export const ROLE_2_MENUS_PHYS = [
  '1', '1093', '1094', '1100', '1107', '1117', '100', '101', '102', '1126', '103', '104',
  '105', '107', '108', '109', '1138', '1224', '1225', '500', '501', '2', '1077', '1078',
  '1083', '1084', '1090', '106', '110', '111', '112', '113', '1024', '1025', '1026', '1027',
  '1028', '1029', '1030', '1031', '1032', '1033', '1034', '1035', '1036', '1037', '1038', '1039',
  '1040', '1042', '1043', '1045', '1046', '1048', '1050', '1051', '1052', '1053', '1054', '1056',
  '1057', '1058', '2083', '1059', '1060', '1063', '1064', '1065', '1066', '1067', '1070', '1075',
  '1082', '1085', '1086', '1087', '1088', '1089', '1091', '1092', '1095', '1096', '1097', '1098',
  '1101', '1102', '1103', '1104', '1105', '1106', '1108', '1109', '1127', '1128', '1129', '1130',
  '1132', '1133', '1134', '1135', '1136', '1137', '114', '1139', '115', '1140', '116', '1141',
  '1142', '1143', '1150', '1161', '1162', '1166', '1173', '1174', '1178', '1226', '1227', '1228',
  '1229', '1237', '1238', '1239', '1240', '1241', '1242', '1243', '1254', '1255', '1256', '1257',
  '1258', '1259', '1260', '1261', '1263', '1264', '1265', '1266', '1267', '1001', '1002', '1003',
  '1004', '1005', '1006', '1007', '1008', '1009', '1010', '1011', '1012', '1013', '1015', '1017',
  '1018', '1019', '1020', '1021', '1022', '1023', '1281', '1282', '2000', '2002', '2003', '2004',
  '2005', '2006', '2008', '2009', '2010', '2011', '2012', '2019', '2020', '2021', '2022', '2023',
  '2025', '2027', '2028', '2029', '2014', '2015', '2016', '2017', '2018', '2739', '2740', '2758',
  '2759', '2362', '2387', '2030', '6200', '6205', '6206', '6207', '6202', '6203', '6204', '6201',
]

/** 直接写一行角色（只填本夹具用得到的列）。 */
export async function insertPermissionRole(
  db: Db,
  id: number,
  code: string,
  tenantId: number,
  overrides: { dataScope?: number; deptIds?: string; updateTime?: string } = {},
): Promise<void> {
  await query(db,
    `INSERT INTO system_role
      (create_time, update_time, id, updater, creator, code, sort, name, tenant_id,
       remark, status, type, data_scope, data_scope_dept_ids)
      VALUES ('2024-01-01 00:00:00', ?, ?, 1, 1, ?, 1, ?, ?, '', 1, 2, ?, ?)`,
    [
      overrides.updateTime ?? '2024-01-02 00:00:00',
      id,
      code,
      code,
      tenantId,
      overrides.dataScope ?? 1,
      overrides.deptIds ?? '[]',
    ],
  )
}

/** 直接写一行用户。 */
export async function insertPermissionUser(
  db: Db,
  id: number,
  username: string,
  tenantId: number,
): Promise<void> {
  await query(db,
    `INSERT INTO system_users
      (create_time, update_time, id, updater, creator, tenant_id, remark, status,
       username, user_type)
      VALUES ('2024-01-01 00:00:00', '2024-01-02 00:00:00', ?, 1, 1, ?, '', 1, ?, 1)`,
    [id, tenantId, username],
  )
}

/**
 * 写一行 `role_menu_mapping`。
 *
 * 收**字符串**（十进制原文）：19 位编号经 `number` 中转会被 sql.js 按 IEEE754
 * 舍成同一个 double（`9000000000020` 与 `9000000000021` 都会变成
 * `9000000000020`），而这一组夹具里正有两个这样的编号。写字符串由驱动按列类型
 * 解析，与真库对拍的前提。
 */
export async function insertRoleMenus(
  db: Db,
  roleId: number,
  menuIds: readonly string[],
): Promise<void> {
  for (const menuId of menuIds) {
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [
      roleId,
      menuId,
    ])
  }
}

/** 写一行 `system_user_role`。 */
export async function insertUserRoles(
  db: Db,
  userId: number,
  roleIds: readonly number[],
): Promise<void> {
  for (const roleId of roleIds) {
    await query(db, 'INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [
      userId,
      roleId,
    ])
  }
}

/** 读回某角色的授权（按 sql.js 的返回序，**不带 `ORDER BY`**）。 */
export async function roleMenuRowsOf(db: Db, roleId: number): Promise<string[]> {
  const result = await query<{ readonly menu_id: number | string }>(
    db,
    'SELECT menu_id FROM role_menu_mapping WHERE role_id = ?',
    [roleId],
  )
  return result.rows.map((row) => String(row.menu_id))
}

/** 读回某用户的角色（同上）。 */
export async function userRoleRowsOf(db: Db, userId: number): Promise<string[]> {
  const result = await query<{ readonly role_id: number | string }>(
    db,
    'SELECT role_id FROM system_user_role WHERE user_id = ?',
    [userId],
  )
  return result.rows.map((row) => String(row.role_id))
}

/** 读回主行的 `update_time`（验证三个 `assign*` 都刷新它）。 */
export async function roleUpdateTimeOf(db: Db, roleId: number): Promise<unknown> {
  const result = await query<{ readonly update_time: unknown }>(
    db,
    'SELECT update_time FROM system_role WHERE id = ?',
    [roleId],
  )
  return result.rows[0]?.update_time
}

/** 读回主行的 `data_scope` / `data_scope_dept_ids`（原文）。 */
export async function roleDataScopeOf(
  db: Db,
  roleId: number,
): Promise<{ readonly dataScope: unknown; readonly deptIds: unknown }> {
  const result = await query<{ readonly data_scope: unknown; readonly dept_ids: unknown }>(
    db,
    'SELECT data_scope, data_scope_dept_ids AS dept_ids FROM system_role WHERE id = ?',
    [roleId],
  )
  return { dataScope: result.rows[0]?.data_scope, deptIds: result.rows[0]?.dept_ids }
}

/** 用户主行的 `update_time`。 */
export async function userUpdateTimeOf(db: Db, userId: number): Promise<unknown> {
  const result = await query<{ readonly update_time: unknown }>(
    db,
    'SELECT update_time FROM system_users WHERE id = ?',
    [userId],
  )
  return result.rows[0]?.update_time
}

/** 四行角色 + 三行用户 + `role 155` 的 37 条 + `role 2` 的 204 条 + 一条孤儿行。 */
export async function seedPermissionDatabase(db: Db): Promise<void> {
  for (const [id, code, tenantId] of PERMISSION_ROLES) {
    await insertPermissionRole(db, id, code, tenantId)
  }
  for (const [id, username, tenantId] of PERMISSION_USERS) {
    await insertPermissionUser(db, id, username, tenantId)
  }
  await insertRoleMenus(db, 155, ROLE_155_MENUS_PHYS)
  await insertRoleMenus(db, 2, ROLE_2_MENUS_PHYS)
  // 一条孤儿授权：`system_menu` 里没有 777777。182 实测 `list-role-menus`
  // 照原样把它读回来（它是从边表投影的，不 join 菜单表）。
  await insertRoleMenus(db, 3, ['777777'])
  await insertUserRoles(db, 1, [1, 2])
  await insertUserRoles(db, 5, [3])
  // `7` 零角色：`list-user-roles?userId=7` 回 `[]`。
}
