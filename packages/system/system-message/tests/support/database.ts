import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import {
  DictData,
  LowcodeRuntimeContract,
  Notice,
  NoticeScope,
  NotifyTemplate,
  SystemDept,
  SystemRole,
  SystemUser,
  SystemUserDept,
  SystemUserRole,
  UserMessage,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {

  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type DbSession,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'

/**
 * `system/message` 三份用例共用的**真 sql.js** 夹具 —— 连的是 ts-grm。
 *
 * ## 为什么夹具本身也不能用假库
 *
 * 本包的读侧几乎不手写 SQL：`db.queries(model, properties)` 与
 * `db.selects(model, properties)` 都按**描述符**投影（`bigint` 列自动
 * `cast(… as text)`），写侧走 `saveModelOnSession()` / `insertsIn()`。
 * 记录式假库只能抄一遍 SQL 文本再断言它等于自己，而这一层真正的可观测行为
 * 全在**形状**上：键序、`null` 即缺键与空串保留的差别、`/page` 与 `/list` 两套
 * 视图、`readStatus` 读列还是推时间，上面这些一条都拦不住。
 *
 * ## 建的是**PG 交付末态**，不是 SQLite 基线
 *
 * 三个差异都是**已知的方言漂移**，夹具按 PG（交付基线、JVM 探针的来源）建：
 *
 * | 表 | SQLite 基线 | PG 交付末态（夹具照这个） |
 * | --- | --- | --- |
 * | `system_notify_template` | 无 `type` / `nickname` | 两列都在（`type` NOT NULL 默认 0） |
 * | `system_notice_scope` | 只有 `notice_id` / `scope_id`（复合主键） | 序列主键 + `scope_type` + 五个审计列 |
 * | `system_user_message` | `read_status` 在 | 在（2026-12-06 由迁移补回） |
 *
 * 前两行的差异不是本包的实现选择，而是迁移链的末态分叉（SQLite 侧没有对应的
 * 生成链产物）。它们各自已在 `backend-ts/tests/database/entity-model-bridge.test.ts`
 * 的 sql.js 分支上报出来，属于独立一轮要收口的方言问题 —— 夹具在这里照 PG 建，
 * 是为了让断言里的键集与 182 上 JVM 的输出同一个口径。
 *
 * ## 复合主键两张表不建模型
 *
 * `system_user_dept` / `system_user_role` 是复合主键 —— ts-grm 的 `model()` 只收一个
 * `idKey`，`modelOfDescriptor()` 会显式抛错。夹具**只** `registerDescriptors()`：
 * 本包对它们的读走 `db.selects()` / `db.selectsIn()`，那条端口只读描述符。
 * 生产装配层 `splitModelsOfDescriptors()` 对这两张表的处置逐字相同。
 */
const SCHEMA = `
CREATE TABLE system_user_message (
  id INTEGER NOT NULL,
  content TEXT,
  title TEXT,
  source_id INTEGER,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  user_id INTEGER,
  type TEXT NOT NULL,
  urgent_status TEXT,
  params TEXT,
  read_time TEXT,
  read_status INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);
CREATE TABLE system_notify_template (
  id INTEGER NOT NULL,
  code TEXT NOT NULL,
  content TEXT NOT NULL,
  name TEXT,
  remark TEXT,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  status INTEGER NOT NULL,
  type INTEGER NOT NULL DEFAULT 0,
  nickname TEXT,
  params TEXT,
  PRIMARY KEY (id)
);
CREATE TABLE system_notice (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  title TEXT NOT NULL,
  content TEXT,
  message_type TEXT NOT NULL,
  level TEXT,
  end_time TEXT,
  start_time TEXT,
  publisher_dept TEXT,
  published_time TEXT,
  publish_status TEXT NOT NULL DEFAULT '0',
  PRIMARY KEY (id)
);
CREATE TABLE system_notice_scope (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL,
  scope_type TEXT NOT NULL,
  scope_id INTEGER NOT NULL,
  creator TEXT DEFAULT '',
  create_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updater TEXT DEFAULT '',
  update_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted INTEGER NOT NULL DEFAULT 0,
  tenant_id INTEGER NOT NULL DEFAULT 0,
  deleted_time TEXT NOT NULL DEFAULT '1970-01-01 00:00:00',
  UNIQUE (notice_id, scope_type, scope_id)
);
CREATE TABLE system_users (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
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
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  email TEXT,
  leaf_flag INTEGER NOT NULL,
  name TEXT,
  phone TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  tenant_id INTEGER,
  parent_id INTEGER,
  leader_user_id INTEGER,
  PRIMARY KEY (id)
);
CREATE TABLE system_role (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  data_scope INTEGER,
  name TEXT,
  remark TEXT,
  data_scope_dept_ids TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  tenant_id INTEGER,
  type INTEGER,
  PRIMARY KEY (id)
);
CREATE TABLE system_user_dept (
  user_id INTEGER NOT NULL,
  dept_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, dept_id)
);
CREATE TABLE system_user_role (
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY,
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
  value TEXT NOT NULL
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT NOT NULL,
  contract_config TEXT
);
`

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface MessageDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换（与 `system-post` 的夹具同一条理由）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：表名 / 列名例外挂在**命名策略**上；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前；
 * 4. `registerDescriptors()` 给两张复合主键边表补描述符（不建模型）；
 * 5. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条。
 */
export async function openMessageSqlite(): Promise<MessageDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const descriptions = DESCRIPTORS
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(descriptions),
    },
  })
  const db = root.grmDb
  db.registerModels('system-message-tests', MODELLED_DESCRIPTORS.map(modelOfDescriptor))
  await db.ready()
  registerDescriptors(UNMODELLED_DESCRIPTORS)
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
 * 十一张表的描述符，全部从**实体声明**投影。
 *
 * 手写列名会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、
 * 在真应用里 500」。生产路径上这些表由 `registerGrmModels()` 用同一份
 * `SYSTEM_ENTITIES` 注册。
 */
const MESSAGE_DESCRIPTOR: ModelDescriptor = grmModelOf(UserMessage)
const TEMPLATE_DESCRIPTOR: ModelDescriptor = grmModelOf(NotifyTemplate)
const NOTICE_DESCRIPTOR: ModelDescriptor = grmModelOf(Notice)
const NOTICE_SCOPE_DESCRIPTOR: ModelDescriptor = grmModelOf(NoticeScope)
const USER_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemUser)
const DEPT_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemDept)
const ROLE_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemRole)
const DICT_DESCRIPTOR: ModelDescriptor = grmModelOf(DictData)
const CONTRACT_DESCRIPTOR: ModelDescriptor = grmModelOf(LowcodeRuntimeContract)
const USER_DEPT_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemUserDept)
const USER_ROLE_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemUserRole)

const DESCRIPTORS: readonly ModelDescriptor[] = [
  MESSAGE_DESCRIPTOR,
  TEMPLATE_DESCRIPTOR,
  NOTICE_DESCRIPTOR,
  NOTICE_SCOPE_DESCRIPTOR,
  USER_DESCRIPTOR,
  DEPT_DESCRIPTOR,
  ROLE_DESCRIPTOR,
  DICT_DESCRIPTOR,
  CONTRACT_DESCRIPTOR,
  USER_DEPT_DESCRIPTOR,
  USER_ROLE_DESCRIPTOR,
]

/** 建模型的九张（`NoticeScope` 的 `id` 是序列，语义上是三列唯一 —— 见下）。 */
const MODELLED_DESCRIPTORS: readonly ModelDescriptor[] = [
  MESSAGE_DESCRIPTOR,
  TEMPLATE_DESCRIPTOR,
  NOTICE_DESCRIPTOR,
  USER_DESCRIPTOR,
  DEPT_DESCRIPTOR,
  ROLE_DESCRIPTOR,
  DICT_DESCRIPTOR,
  CONTRACT_DESCRIPTOR,
]

/**
 * 只登记描述符、不建模型的三张。
 *
 * `system_user_dept` / `system_user_role` 是复合主键（建不出模型）；
 * `system_notice_scope` 的 `id` 是 `nextval` 序列主键，`id` **不在**本包声明的
 * 属性集合里，而 `saveModel` 的 INSERT 要求主键有值 —— 所以它也只走
 * `insertsIn()` / `deletesIn()` / `selects()` 的描述符端口。
 * 生产装配层对这三张的处置相同（前两张靠 `splitModelsOfDescriptors()` 的跳过分支，
 * 第三张虽然能建模型，但没有任何一处按模型读写它）。
 */
const UNMODELLED_DESCRIPTORS: readonly ModelDescriptor[] = [
  NOTICE_SCOPE_DESCRIPTOR,
  USER_DEPT_DESCRIPTOR,
  USER_ROLE_DESCRIPTOR,
]

/** 登录主体（`admin`，租户 2002）。 */
export const ADMIN_ID = '1'

/** 另一个租户（用来测「别的租户的行等同不存在」）。 */
export const OTHER_TENANT_ID = '9999'

/** 一条站内信的种子行。 */
export interface UserMessageSeed {
  readonly id: string
  readonly userId: string | null
  readonly tenantId: string | null
  readonly type: string
  readonly sourceId?: string | null
  readonly urgentStatus?: string | null
  readonly title?: string | null
  readonly content?: string | null
  readonly params?: string | null
  readonly readTime?: string | null
  readonly readStatus?: boolean
  readonly creator?: string | null
  readonly updater?: string | null
  readonly createTime: string
  readonly updateTime?: string | null
}

/**
 * 七行站内信，覆盖六条真实口径（每条都对应一条会静默出错的判据）。
 *
 * | 行 | 覆盖什么 |
 * | --- | --- |
 * | `1001` | `read_time IS NULL` ⇒ 未读 |
 * | `1002` | **`read_status = false` 而 `read_time` 有值** —— 真库 10 行全是这样；「已读」必须读列而不是推时间 |
 * | `1003` | 另一个 `type`，用于 `?type=` 过滤与页签 |
 * | `1004` | 别的用户（`/page` `/get` 的越权边界） |
 * | `1005` | 别的租户 |
 * | `1006` | `source_id` 指向一条公告（`/get` 的 `source_id = ? OR id = ?`） |
 * | `2125645925904969728` | 19 位编号：`cast(… as text)` 不丢精度 |
 */
export const MESSAGE_SEED: readonly UserMessageSeed[] = [
  {
    id: '1001', userId: '1', tenantId: '2002', type: 'notice',
    title: 'A1', content: 'alpha content', readTime: null,
    createTime: '2026-01-01 10:00:00',
  },
  {
    id: '1002', userId: '1', tenantId: '2002', type: 'notice',
    title: 'B2', content: 'beta content', readTime: '2026-01-02 10:00:00', readStatus: false,
    createTime: '2026-01-02 10:00:00',
  },
  {
    id: '1003', userId: '1', tenantId: '2002', type: 'repair',
    title: 'C3', content: 'fix pump', urgentStatus: '2',
    params: '{"orderNo": "R-1"}', createTime: '2026-01-03 10:00:00',
  },
  {
    id: '1004', userId: '2', tenantId: '2002', type: 'notice',
    title: 'D4', content: 'delta content', createTime: '2026-01-04 10:00:00',
  },
  {
    id: '1005', userId: '1', tenantId: '9999', type: 'notice',
    title: 'E5', content: 'epsilon content', createTime: '2026-01-05 10:00:00',
  },
  {
    id: '1006', userId: '1', tenantId: '2002', type: 'announcement', sourceId: '2001',
    title: 'F6', content: 'zeta content', createTime: '2026-01-06 10:00:00',
    creator: '1', updater: '1', updateTime: '2026-01-06 11:00:00',
  },
  {
    id: '2125645925904969728', userId: '1', tenantId: '2002', type: 'notice',
    title: 'G7', content: 'eta content', createTime: '2026-01-07 10:00:00',
  },
]

/** 一条公告的种子行。 */
export interface NoticeSeed {
  readonly id: string
  readonly tenantId: string | null
  readonly title: string
  readonly messageType: string
  readonly level?: string | null
  readonly content?: string | null
  readonly publishStatus?: string
  readonly publishedTime?: string | null
  readonly publisherDept?: string | null
  readonly startTime?: string | null
  readonly endTime?: string | null
  readonly createTime: string
  readonly updateTime?: string | null
  readonly creator?: string | null
  readonly updater?: string | null
}

/**
 * 三条公告：一条带三组接收范围、一条空范围、一条别的租户。
 *
 * `2001` 的三组范围故意**不全**指向 `admin`：`publish` 要算
 * `users ∪ depts 的用户 ∪ roles 的用户`，只有「每条来源都命中不同的人」才证得出
 * 是并集而不是任一单源。
 */
export const NOTICE_SEED: readonly NoticeSeed[] = [
  {
    id: '2001', tenantId: '2002', title: 'PUBTEST', messageType: 'notice', level: 'normal',
    content: 'body', publishStatus: '0', publisherDept: 'dept',
    createTime: '2026-02-01 10:00:00', creator: '1', updater: '1', updateTime: '2026-02-01 10:00:00',
  },
  {
    id: '2002', tenantId: '2002', title: 'UP', messageType: 'notice',
    createTime: '2026-02-02 10:00:00', creator: '1',
  },
  {
    id: '2003', tenantId: '9999', title: 'TENANT9999', messageType: 'announcement',
    createTime: '2026-02-03 10:00:00',
  },
]

/** 公告 `2001` 的三组接收范围（`dept → role → user` 是插入序，也是返回序）。 */
export const NOTICE_SCOPE_SEED: readonly {
  readonly noticeId: string
  readonly scopeType: string
  readonly scopeId: string
}[] = [
  { noticeId: '2001', scopeType: 'notice_dept', scopeId: '103' },
  { noticeId: '2001', scopeType: 'notice_role', scopeId: '2' },
  { noticeId: '2001', scopeType: 'notice_user', scopeId: '1' },
]

/** 两条模板（`notice` 是公告发布与 `send-notify` 的渲染源）。 */
export const TEMPLATE_SEED: readonly {
  readonly id: string
  readonly code: string
  readonly content: string
  readonly name: string | null
  readonly status: number
  readonly params: string | null
  readonly remark?: string | null
  readonly createTime: string
}[] = [
  {
    id: '3001', code: 'notice', content: '标题：{title}', name: 'NAME1', status: 1,
    params: '["name"]', remark: '备注', createTime: '2026-03-01 10:00:00',
  },
  {
    id: '3002', code: 'zzTpl', content: 'c3', name: null, status: 0,
    params: null, createTime: '2026-03-02 10:00:00',
  },
]

/**
 * 直接灌库，**不经过被测写端口**。
 *
 * 走 `db.connection().query()` 而不是 `write.create()`：这里要的是「把库填成
 * 迁移脚本的样子」，用被测代码准备夹具会让它一坏全红，而红的地方看起来是用例自己。
 */
export async function seedMessageDatabase(db: Db): Promise<void> {
  for (const row of MESSAGE_SEED) {
    await db.connection().query(
      `INSERT INTO system_user_message
        (id, content, title, source_id, create_time, update_time, updater, creator,
         tenant_id, user_id, type, urgent_status, params, read_time, read_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.content ?? null,
        row.title ?? null,
        row.sourceId ?? null,
        row.createTime,
        row.updateTime ?? row.createTime,
        row.updater ?? null,
        row.creator ?? null,
        row.tenantId,
        row.userId,
        row.type,
        row.urgentStatus ?? null,
        row.params ?? null,
        row.readTime ?? null,
        row.readStatus === true ? 1 : 0,
      ],
    )
  }
  for (const row of NOTICE_SEED) {
    await db.connection().query(
      `INSERT INTO system_notice
        (id, create_time, update_time, updater, creator, tenant_id, title, content,
         message_type, level, end_time, start_time, publisher_dept, published_time, publish_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.createTime,
        row.updateTime ?? row.createTime,
        row.updater === undefined ? null : row.updater,
        row.creator === undefined ? null : row.creator,
        row.tenantId,
        row.title,
        row.content ?? null,
        row.messageType,
        row.level ?? null,
        row.endTime ?? null,
        row.startTime ?? null,
        row.publisherDept ?? null,
        row.publishedTime ?? null,
        row.publishStatus ?? '0',
      ],
    )
  }
  for (const row of NOTICE_SCOPE_SEED) {
    await db.connection().query(
      `INSERT INTO system_notice_scope (notice_id, scope_type, scope_id) VALUES (?, ?, ?)`,
      [row.noticeId, row.scopeType, row.scopeId],
    )
  }
  for (const row of TEMPLATE_SEED) {
    await db.connection().query(
      `INSERT INTO system_notify_template
        (id, code, content, name, remark, create_time, update_time, updater, creator,
         status, type, nickname, params)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, 0, NULL, ?)`,
      [
        row.id,
        row.code,
        row.content,
        row.name,
        row.remark ?? null,
        row.createTime,
        row.createTime,
        row.status,
        row.params,
      ],
    )
  }
  await seedUsers(db)
  await seedDictData(db)
}

/**
 * 三个用户 / 三个部门 / 两个角色。
 *
 * `admin`（1）在部门 `100` + `103` 里 —— `/page` 的 `publisherDeptNames` 与
 * `recipientDeptNames` 都要靠这条**多对多**才非空（`system_users.dept_id`
 * 那类「主部门」列在本仓实体里不存在，正是为了逼出这一条）。
 */
async function seedUsers(db: Db): Promise<void> {
  const users: readonly (readonly [string, string, string, string, number, string | null])[] = [
    ['1', 'admin', '管理员', '1', 1, '2002'],
    ['2', 'alice', '爱丽丝', '2', 1, '2002'],
    ['3', 'outsider', '外部用户', '1', 1, '9999'],
  ]
  for (const [id, username, nickname, sex, status, tenantId] of users) {
    await db.connection().query(
      `INSERT INTO system_users
        (id, create_time, update_time, updater, creator, tenant_id, avatar, detail_address,
         email, entry_date, id_card, login_date, login_ip, mobile, nation, native_place,
         nickname, password, realname, remark, sex, status, user_type, username, work_no,
         current_area_id)
       VALUES (?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, NULL, NULL, NULL, NULL, ?, NULL, NULL,
               ?, NULL, NULL, NULL, ?, ?, 2, ?, NULL, NULL)`,
      [
        id, '2026-01-01 00:00:00', '2026-01-01 00:00:00', tenantId,
        `${username}@x.io`, `1380000000${id}`, nickname, sex, status, username,
      ],
    )
  }
  const depts: readonly (readonly [string, string, number, number])[] = [
    ['100', '水处理厂', 0, 0],
    ['101', '深圳总公司', 1, 100],
    ['103', '研发部门', 1, 101],
  ]
  for (const [id, name, sort, parentId] of depts) {
    await db.connection().query(
      `INSERT INTO system_dept
        (id, create_time, update_time, updater, creator, email, leaf_flag, name, phone,
         sort, status, tenant_id, parent_id, leader_user_id)
       VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 1, 2002, ?, NULL)`,
      [
        id, '2026-01-01 00:00:00', '2026-01-01 00:00:00', 'ry@qq.com',
        id === '103' ? 1 : 0, name, '15888888888', sort, parentId,
      ],
    )
  }
  const roles: readonly (readonly [string, string, string, number, number])[] = [
    ['1', 'super_admin', '超级管理员', 1, 1],
    ['2', 'common', '普通角色', 2, 2],
  ]
  for (const [id, code, name, sort, dataScope] of roles) {
    await db.connection().query(
      `INSERT INTO system_role
        (id, create_time, update_time, updater, creator, code, data_scope, name, remark,
         data_scope_dept_ids, sort, status, tenant_id, type)
       VALUES (?, ?, ?, NULL, 1, ?, ?, ?, ?, NULL, ?, 1, 2002, 1)`,
      [id, '2026-01-01 00:00:00', '2026-01-01 00:00:00', code, dataScope, name, name, sort],
    )
  }
  const userDepts: readonly (readonly [string, string])[] = [['1', '100'], ['1', '103'], ['2', '103']]
  for (const [userId, deptId] of userDepts) {
    await db.connection().query('INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)', [userId, deptId])
  }
  const userRoles: readonly (readonly [string, string])[] = [['1', '1'], ['2', '2']]
  for (const [userId, roleId] of userRoles) {
    await db.connection().query('INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [userId, roleId])
  }
}

/**
 * 字典行：**只有真库真有的那几个**。
 *
 * `system_user_message_type` 一行都没有是**故意的** —— 真库如此，而
 * `/tabs` 的行为正是靠它：超管的页签只剩 `all` 一条（`configuredMessageTypes()`
 * 是纯库查询）。补上静态那七个类型会让这条判据永远测不到。
 *
 * `system_notice_level` 也一行都没有：它的文案只能来自静态目录，
 * 用来钉「静态先铺」那半边。
 */
async function seedDictData(db: Db): Promise<void> {
  const rows: readonly (readonly [string, string, string, string, number])[] = [
    ['27', 'common_status', '关闭', '0', 2],
    ['28', 'common_status', '开启', '1', 1],
    ['8100000000005', 'system_notice_publish_status', '未发布', '0', 1],
    ['8100000000006', 'system_notice_publish_status', '已发布', '1', 2],
    ['14', 'system_notice_type', '通知', 'notice', 10],
    ['15', 'system_notice_type', '公告', 'announcement', 20],
    ['8100000000019', 'system_user_message_read_status', '未读', 'false', 1],
    ['8100000000020', 'system_user_message_read_status', '已读', 'true', 2],
  ]
  for (const [id, dictType, label, value, sort] of rows) {
    await db.connection().query(
      `INSERT INTO system_dict_data
        (id, create_time, update_time, updater, creator, deleted, color_type, css_class,
         dict_type, label, remark, sort, status, value)
       VALUES (?, ?, NULL, NULL, NULL, 0, NULL, NULL, ?, ?, NULL, ?, 1, ?)`,
      [id, '2026-01-01 00:00:00', dictType, label, sort, value],
    )
  }
}

/**
 * `MODEL:*` 契约的**真快照**，从 Flyway 迁移里读原文。
 *
 * 与 `system-post` / `system-user` 的夹具同一条理由：手写属性表等于把
 * 「硬编码字段表」搬回测试里，而 `required` / `createWritable` 抄错一位的后果是
 * 「包内全绿、真库 400」。读真迁移的另一个好处是契约一变测试就跟着变。
 */
const MESSAGE_CONTRACT_MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../migrations/postgres/system/message'
    + '/R__lowcode_runtime_contract_lib_biz_system_message.sql',
)

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文（`$lowcode$` 串）。 */
export function lowcodeContractJsonOf(contractKey: string): string {
  const sql = readFileSync(MESSAGE_CONTRACT_MIGRATION, 'utf8')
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

/** 三个 `MODEL:*` 契约，`target_module` 取真迁移里的 `:lib:system:message`。 */
export async function insertMessageContracts(db: Db): Promise<void> {
  for (const contractKey of ['MODEL:notice', 'MODEL:notifyTemplate', 'MODEL:userMessage']) {
    await db.connection().query(
      `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
       VALUES (?, ?, ?, NULL)`,
      [contractKey, ':lib:system:message', lowcodeContractJsonOf(contractKey)],
    )
  }
}

/** 一行站内信的原始列（断言「落库到底是什么」时不经过被测代码）。 */
export async function messageRow(
  db: Db,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await db.connection().query<Record<string, unknown>>(
    `SELECT CAST(id AS TEXT) AS id, content, title, source_id, create_time, update_time,
            updater, creator, tenant_id, user_id, type, urgent_status, params, read_time, read_status
     FROM system_user_message WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [id],
  )
  return result.rows[0] ?? null
}

/** 一行公告的原始列。 */
export async function noticeRow(
  db: Db,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await db.connection().query<Record<string, unknown>>(
    `SELECT CAST(id AS TEXT) AS id, create_time, update_time, updater, creator, tenant_id,
            title, content, message_type, level, end_time, start_time, publisher_dept,
            published_time, publish_status
     FROM system_notice WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [id],
  )
  return result.rows[0] ?? null
}

/** 一行模板的原始列。 */
export async function templateRow(
  db: Db,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await db.connection().query<Record<string, unknown>>(
    `SELECT CAST(id AS TEXT) AS id, code, content, name, remark, create_time, update_time,
            updater, creator, status, type, params
     FROM system_notify_template WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [id],
  )
  return result.rows[0] ?? null
}

/**
 * 一条公告的接收范围边（`scope_type → scope_id`，按边表 `id` 升序）。
 *
 * 顺序是可见行为：`publish` 的响应把六组 id 都摊成同一份 `scope_id` 序列，
 * 而那个序列就是插入序 `dept → role → user`。断言成 `Set` 就测不到它。
 */
export async function noticeScopeEdges(
  db: Db,
  noticeId: string,
): Promise<readonly { readonly scopeType: string; readonly scopeId: string }[]> {
  const result = await db.connection().query<{ scope_type: unknown; scope_id: unknown }>(
    `SELECT scope_type, CAST(scope_id AS TEXT) AS scope_id
     FROM system_notice_scope WHERE CAST(notice_id AS TEXT) = CAST(? AS TEXT) ORDER BY id`,
    [noticeId],
  )
  return result.rows.map((row) => ({ scopeType: String(row.scope_type), scopeId: String(row.scope_id) }))
}

/** 事务内读一行（验「同一会话看得到未提交的写」时用）。 */
export async function messageRowIn(
  session: DbSession,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await session.query<Record<string, unknown>>(
    `SELECT CAST(id AS TEXT) AS id, title, read_time FROM system_user_message
     WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [id],
  )
  return result.rows[0] ?? null
}
