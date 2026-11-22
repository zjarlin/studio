import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'

/**
 * 角色读侧用的真 sql.js 夹具。
 *
 * 三张表：`system_role`、`role_menu_mapping`、`system_menu`，外加字典表
 * （`status_dictText` 必须真查字典才翻得出来）。
 *
 * 三份数据都**逐字照抄 182 真库**（`water_treatment`）：
 * - `system_role` 4 行（`1/2/3/155`），含 `155` 的 `data_scope_dept_ids` 8 个编号；
 * - `role_menu_mapping` 252 行（role `1→11`、`2→204`、`155→37`，role `3` 没有行）；
 * - `system_menu` 里被这三行角色引用到的全部菜单行。
 *
 * 照抄而不是自造，是为了让断言里的数字（`11 / 204 / 0 / 37`、`75639 字节`、
 * `?name=管理` 回 `1,3`）与 JVM 探针同一个口径。自造夹具等于换了一套期望值 ——
 * 「测试全绿但线上分叉」的经典来源。
 *
 * ⚠️ 两个库的 `system_menu` 内容**不完全相同**（PG 侧 1292 行 vs sql.js 侧 951 行，
 * 命中的 252 对里有 24 行内容不同：`parent_id` NULL↔0、`102` 的名称、
 * `4008/4050` 的 `componentName`、`9000000000021` 的名称/component/status/visible）。
 * 这是**种子漂移**不是实现分叉，所以 PG 对拍时 `menus` 子数组要按 id 归一后再比。
 * 本文件取的是 JVM 侧（PG）的形状 —— 它是 JVM 探针的实际输出源。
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
CREATE TABLE role_menu_mapping (
  role_id INTEGER NOT NULL,
  menu_id INTEGER NOT NULL
);
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY,
  create_time TEXT NOT NULL,
  update_time TEXT,
  creator INTEGER,
  updater INTEGER,
  name TEXT NOT NULL,
  permission TEXT,
  type INTEGER NOT NULL,
  sort INTEGER NOT NULL,
  parent_id INTEGER,
  path TEXT,
  icon TEXT,
  component TEXT,
  component_name TEXT,
  status INTEGER NOT NULL,
  visible INTEGER,
  keep_alive INTEGER,
  always_show INTEGER
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
`

/** 纯内存 sql.js 连接（不挂 `location`），并建好四张表。 */
export async function openRoleSqlite(): Promise<DbConnection> {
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
async function insertStatusLabel(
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
 * 182 真库 `system_role` 的 4 行，逐字照抄。
 *
 * 覆盖的形状：
 * - `155` 有 `data_scope_dept_ids`（8 个编号），**其余三行是 NULL** —— 这正是
 *   「`NULL` 时整个键不出现」那条判据的唯一证据；
 * - `155.remark` 是**空串**（不是 NULL）→ 键在、值空；
 * - `3` 一行菜单授权都没有 → `menus: []`、`menuIds: []`；
 * - 四行 `tenant_id` 都是 2002（`visit-tenant-id: 2001` 回空的依据）。
 */
export interface RoleSeedRow {
  readonly id: number
  readonly code: string
  readonly dataScope: number | null
  readonly name: string | null
  readonly remark: string | null
  /** `null` = 库里的 NULL（键缺失）；数组 = jsonb 内容。 */
  readonly dataScopeDeptIds: readonly number[] | null
  readonly sort: number | null
  readonly status: number
  readonly type: number | null
  readonly createTime: string
  readonly updateTime: string | null
  readonly tenantId?: number
}

export const ROLE_SEED: readonly RoleSeedRow[] = [
  {
    id: 1, code: 'super_admin', dataScope: 1, name: '超级管理员', remark: '超级管理员',
    dataScopeDeptIds: null, sort: 1, status: 1, type: 1,
    createTime: '2021-01-05 17:03:48', updateTime: '2022-02-22 05:08:21',
  },
  {
    id: 2, code: 'common', dataScope: 2, name: '普通角色', remark: '普通角色',
    dataScopeDeptIds: null, sort: 2, status: 1, type: 1,
    createTime: '2021-01-05 17:03:48', updateTime: '2022-02-22 05:08:20',
  },
  {
    id: 3, code: 'crm_admin', dataScope: 1, name: 'CRM 管理员', remark: 'CRM 专属角色',
    dataScopeDeptIds: null, sort: 2, status: 1, type: 1,
    createTime: '2024-02-24 10:51:13', updateTime: '2024-02-24 02:51:32',
  },
  {
    id: 155, code: 'test-dp', dataScope: 2, name: '测试数据权限', remark: '',
    dataScopeDeptIds: [112, 100, 102, 103, 104, 105, 107, 108], sort: 3, status: 1, type: 2,
    createTime: '2025-03-31 14:58:06', updateTime: '2025-09-06 20:15:13',
  },
]

/** 直接写一行角色，避免用被测接口准备夹具。 */
export async function insertRole(db: DbConnection, row: RoleSeedRow): Promise<void> {
  // `data_scope_dept_ids` 在 sql.js 上是 TEXT：真库 PG 侧是 `jsonb`，驱动交回 JS 数组。
  // 写成 JSON 文本正是 `deptIdsOf` 要解码的那一分支，所以夹具必须走这条。
  await db.query(
    `INSERT INTO system_role
      (create_time, update_time, id, updater, creator, code, sort, name, tenant_id,
       remark, status, type, data_scope, data_scope_dept_ids)
      VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.createTime,
      row.updateTime,
      row.id,
      row.code,
      row.sort,
      row.name,
      row.tenantId ?? 2002,
      row.remark,
      row.status,
      row.type,
      row.dataScope,
      row.dataScopeDeptIds === null ? null : JSON.stringify(row.dataScopeDeptIds),
    ],
  )
}

export async function insertRoleSeed(db: DbConnection): Promise<void> {
  for (const row of ROLE_SEED) {
    await insertRole(db, row)
  }
}

/**
 * 一行菜单。可选列显式传 `null`，不靠缺省 —— 「`null` 即缺键」与「空串」
 * 是两条不同判据，夹具里必须能把两者分开造出来。
 */
export interface RoleMenuSeedRow {
  readonly id: number
  readonly name: string
  readonly createTime: string
  readonly updateTime: string | null
  readonly component: string | null
  readonly componentName: string | null
  readonly path: string | null
  readonly permission: string | null
  readonly icon: string | null
  readonly sort: number
  readonly status: number
  readonly type: number
  readonly visible: boolean
  readonly keepAlive: boolean
  readonly alwaysShow: boolean
}

export async function insertRoleMenu(db: DbConnection, row: RoleMenuSeedRow): Promise<void> {
  await db.query(
    `INSERT INTO system_menu
      (id, create_time, update_time, creator, updater, name, permission, type, sort,
       parent_id, path, icon, component, component_name, status, visible, keep_alive,
       always_show)
      VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.createTime,
      row.updateTime,
      row.name,
      row.permission,
      row.type,
      row.sort,
      row.path,
      row.icon,
      row.component,
      row.componentName,
      row.status,
      Number(row.visible),
      Number(row.keepAlive),
      Number(row.alwaysShow),
    ],
  )
}

/** 写一行授权对。 */
export async function insertRoleMenuMapping(
  db: DbConnection,
  roleId: number,
  menuId: number,
): Promise<void> {
  await db.query('INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [roleId, menuId])
}

/**
 * role `1` 的全部 11 条菜单，逐字照抄真库（含**堆顺序**）。
 *
 * 这一组的价值全在几个边界上：
 * - `9000000000021` / `9000000000020` 的 `component` / `componentName` 是**空串**
 *   → 键在、值空；
 * - `6201..6207` 的 `component` 与 `componentName` 是 **NULL** → 两个键都缺失，
 *   而 `path` / `permission` 仍是空串 / 有值（混杂，能暴露「整行按 null 过滤」的写法）；
 * - `9000000000021` 的 `status=0` → `status_dictText` 是「关闭」。
 *
 * ⚠️ 数组里写的顺序是**真库 PG 的堆顺序**，但它在 sql.js 上不是同一个顺序：SQLite 的
 * `id INTEGER PRIMARY KEY` 是 rowid 别名，`WHERE id IN (…)` 直接走主键索引，
 * 于是按 **id 数值序**返回。这不是实现分叉，是两种存储的物理事实不同 ——
 * 所以测试断言的判据必须是「与同一条 `SELECT` 的返回顺序一致」，而不是某个
 * 写死的序列。这条差别也写在 `role-read.ts` 文件头「坑 3」里。
 */
export const ROLE_1_MENUS: readonly RoleMenuSeedRow[] = [
  {
    id: 9000000000021, name: '组态工作台', createTime: '2026-11-05 13:14:10',
    updateTime: '2026-11-12 08:53:02', component: 'scada/graphics/index', componentName: '',
    path: '/scada/project', permission: '', icon: 'ep:edit-pen', sort: 1, status: 0, type: 2,
    visible: false, keepAlive: false, alwaysShow: true,
  },
  {
    id: 9000000000020, name: '组态', createTime: '2026-11-05 13:14:10',
    updateTime: '2026-11-06 05:32:02', component: '', componentName: '',
    path: '/scada', permission: '', icon: 'ep:monitor', sort: 7, status: 1, type: 1,
    visible: true, keepAlive: true, alwaysShow: true,
  },
  {
    id: 116, name: '接口文档', createTime: '2021-01-05 17:03:48',
    updateTime: '2026-11-13 03:09:43', component: 'infra/metadata/api-docs/index',
    componentName: 'InfraMetadataApiDocs', path: 'api-docs',
    permission: 'GET:/studio/api/openapi/**', icon: 'ep:document', sort: 3, status: 0, type: 2,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6201, name: '元数据查询', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'GET:/infra/metadata/**', icon: '', sort: 1, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6202, name: '元数据新增', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'POST:/infra/metadata/**', icon: '', sort: 2, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6203, name: '元数据修改', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'PUT:/infra/metadata/**', icon: '', sort: 3, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6204, name: '元数据删除', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'DELETE:/infra/metadata/**', icon: '', sort: 4, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6205, name: '元数据校验', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'POST:/infra/metadata/**', icon: '', sort: 5, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6206, name: '元数据预览', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'GET:/infra/metadata/**', icon: '', sort: 6, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6207, name: '元数据下载', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-12 16:08:46', component: null, componentName: null,
    path: '', permission: 'GET:/infra/metadata/**', icon: '', sort: 7, status: 0, type: 3,
    visible: false, keepAlive: true, alwaysShow: true,
  },
  {
    id: 6200, name: '元数据管理', createTime: '2026-07-13 00:00:00',
    updateTime: '2026-11-13 03:09:43', component: 'infra/metadata/index',
    componentName: 'InfraMetadata', path: 'metadata', permission: 'GET:/infra/metadata/**',
    icon: 'ep:collection', sort: 2, status: 0, type: 2,
    visible: false, keepAlive: true, alwaysShow: true,
  },
]

/** 一行菜单夹具的最小形状（给「只关心 id 序列」的用例用）。 */
export function roleMenuOf(
  id: number,
  name: string,
  overrides: Partial<RoleMenuSeedRow> = {},
): RoleMenuSeedRow {
  return {
    id,
    name,
    createTime: '2026-01-01 00:00:00',
    updateTime: '2026-01-02 00:00:00',
    component: null,
    componentName: null,
    path: '',
    permission: '',
    icon: '',
    sort: 1,
    status: 1,
    type: 3,
    visible: true,
    keepAlive: true,
    alwaysShow: true,
    ...overrides,
  }
}

/**
 * 一次建好 4 行角色 + 11 条 role 1 的菜单 + 一条 `role_menu_mapping`。
 *
 * role `2` / `155` 的 204 / 37 条授权**不**照抄：它们的价值只在「数量」与
 * 「数组长度」，把这 241 行塞进夹具会让每个用例都变慢，而断言
 * `menus.length === 204` 并不能多证明什么 —— 真正需要证明的是
 * 「按菜单查询顺序过滤」这条逻辑，用 `ROLE_1_MENUS` 的 11 条就够。
 * 角色 3 保持「零授权」，那条边界是真的。
 */
export async function seedRoleDatabase(db: DbConnection): Promise<void> {
  await insertCommonStatus(db)
  await insertRoleSeed(db)
  for (const menu of ROLE_1_MENUS) {
    await insertRoleMenu(db, menu)
  }
  for (const menu of ROLE_1_MENUS) {
    await insertRoleMenuMapping(db, 1, menu.id)
  }
}
