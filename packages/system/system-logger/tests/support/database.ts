import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import {
  ApiAccessLog,
  ApiErrorLog,
  DictData,
  LoginLog,
  LowcodeRuntimeContract,
  OperateLog,
  SystemUser,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {

  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'

/**
 * 四张日志表 + 两张参照表共用的**真 sql.js** 夹具 —— 连的是 ts-grm。
 *
 * ## 为什么是这六张
 *
 * | 表 | 谁用 | 守的是什么 |
 * | --- | --- | --- |
 * | `system_operate_log` / `system_login_log` / `infra_api_access_log` / `infra_api_error_log` | 读写两侧 | 主表本身，四张的写引擎是**同一份** |
 * | `system_users` | 读侧 | `fetchPaths` 的 `user.*` / `processUser.*` 要内联用户行 |
 * | `system_dict_data` | `page-list` | `result` 翻中文（`system_login_result`） |
 * | `lowcode_runtime_contract` | 写侧 | `create` / `upsert` 的必填校验 |
 *
 * ## DDL 逐字对齐迁移的**末态**
 *
 * 四张表照抄 `studio/lib/system/logger/src/main/resources/db/migration-sqlite/
 * V20260926_110004__system_logger_baseline.sql`。PG 侧还有一段历史
 * （`V1004` 把公共列搬进 `system_log_record`、`V20260716_153000` 又加回并
 * `DROP TABLE`），但**末态是扁平的**，与 SQLite 基线同形 —— 照末态抄，
 * 不照中间态。
 *
 * ## 契约行从**真迁移文件**抠，不手写
 *
 * `R__lowcode_runtime_contract_lib_biz_system_logger.sql` 是唯一源头：
 * 手写属性表等于把被测实现要消除的「硬编码字段表」搬回测试里，`required` /
 * `createWritable` 抄错一个，`create` 的必填文案就会与真库不同而测试全绿。
 * 这与 `system-post` 的 `insertPostContract()` 是同一套取法。
 */
const SCHEMA = `
CREATE TABLE "system_operate_log" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "action" TEXT NOT NULL,
  "biz_id" INTEGER NOT NULL,
  "extra" TEXT,
  "request_method" TEXT,
  "request_url" TEXT,
  "sub_type" TEXT NOT NULL,
  "tenant_id" INTEGER,
  "trace_id" TEXT,
  "type" TEXT NOT NULL,
  "user_agent" TEXT,
  "user_id" INTEGER,
  "user_ip" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE "system_login_log" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "log_type" INTEGER NOT NULL,
  "request_method" TEXT,
  "request_url" TEXT,
  "result" INTEGER NOT NULL,
  "tenant_id" INTEGER,
  "trace_id" TEXT,
  "user_agent" TEXT,
  "user_ip" TEXT,
  "username" TEXT,
  "user_id" INTEGER,
  PRIMARY KEY ("id")
);
CREATE TABLE "infra_api_access_log" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "application_name" TEXT NOT NULL,
  "begin_time" TEXT NOT NULL,
  "duration" INTEGER NOT NULL,
  "end_time" TEXT NOT NULL,
  "operate_module" TEXT,
  "operate_name" TEXT,
  "operate_type" INTEGER,
  "request_method" TEXT,
  "request_params" TEXT,
  "request_url" TEXT,
  "response_body" TEXT,
  "result_code" INTEGER NOT NULL,
  "result_msg" TEXT,
  "tenant_id" INTEGER,
  "trace_id" TEXT,
  "user_agent" TEXT,
  "user_ip" TEXT,
  "user_id" INTEGER,
  PRIMARY KEY ("id")
);
CREATE TABLE "infra_api_error_log" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "application_name" TEXT NOT NULL,
  "exception_class_name" TEXT NOT NULL,
  "exception_file_name" TEXT NOT NULL,
  "exception_line_number" INTEGER NOT NULL,
  "exception_message" TEXT NOT NULL,
  "exception_method_name" TEXT NOT NULL,
  "exception_name" TEXT NOT NULL,
  "exception_root_cause_message" TEXT NOT NULL,
  "exception_stack_trace" TEXT NOT NULL,
  "exception_time" TEXT NOT NULL,
  "process_status" INTEGER NOT NULL,
  "process_time" TEXT,
  "request_method" TEXT,
  "request_params" TEXT NOT NULL,
  "request_url" TEXT,
  "tenant_id" INTEGER,
  "trace_id" TEXT,
  "user_agent" TEXT,
  "user_ip" TEXT,
  "user_id" INTEGER,
  "process_user_id" INTEGER,
  PRIMARY KEY ("id")
);
CREATE TABLE "system_users" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "tenant_id" INTEGER,
  "remark" TEXT,
  "status" INTEGER NOT NULL,
  "username" TEXT NOT NULL,
  "password" TEXT,
  "nickname" TEXT,
  "dept_id" INTEGER,
  "email" TEXT,
  "mobile" TEXT,
  "sex" INTEGER,
  "avatar" TEXT,
  "login_ip" TEXT,
  "login_date" TEXT,
  "current_area_id" INTEGER,
  "detail_address" TEXT,
  "entry_date" TEXT,
  "id_card" TEXT,
  "nation" TEXT,
  "native_place" TEXT,
  "realname" TEXT,
  "work_no" TEXT,
  "user_type" INTEGER,
  PRIMARY KEY ("id")
);
CREATE TABLE "system_dict_data" (
  "id" INTEGER NOT NULL,
  "create_time" TEXT NOT NULL,
  "update_time" TEXT,
  "updater" INTEGER,
  "creator" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "dict_type" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE "lowcode_runtime_contract" (
  "contract_key" TEXT PRIMARY KEY,
  "target_module" TEXT NOT NULL,
  "route_config" TEXT NOT NULL,
  "contract_config" TEXT
);
`

const LOGGER_MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../migrations/postgres/system/logger'
    + '/R__lowcode_runtime_contract_lib_biz_system_logger.sql',
)

/**
 * 夹具的描述符 —— 全部从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、
 * 在真应用里 500」（`no such column`）。生产路径上这六张表由
 * `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  OperateLog,
  LoginLog,
  ApiAccessLog,
  ApiErrorLog,
  SystemUser,
  DictData,
  LowcodeRuntimeContract,
].map((entity) => grmModelOf(entity))

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface LoggerDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换（与 `system-post/tests/support/database.ts` 逐条相同）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外挂在**命名策略**上，
 *    晚给会得到「驼峰属性被当列名」的 `no such column`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前；
 * 4. 复合主键表要补描述符（本夹具没有，四张日志表都是单列主键）；
 * 5. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条。
 */
export async function openLoggerSqlite(): Promise<LoggerDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.registerModels('system-logger-tests', DESCRIPTORS.map(modelOfDescriptor))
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

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文。 */
export function contractJsonOf(contractKey: string): string {
  const sql = readFileSync(LOGGER_MIGRATION, 'utf8')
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

/** 写入四个日志模型的契约行（写侧的唯一前置）。 */
export async function insertLoggerContracts(db: Db): Promise<void> {
  for (const contractKey of [
    'MODEL:operateLog',
    'MODEL:loginLog',
    'MODEL:apiAccessLog',
    'MODEL:apiErrorLog',
  ]) {
    await db.connection().query(
      `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
       VALUES (?, ?, ?, NULL)`,
      [contractKey, ':lib:system:logger', contractJsonOf(contractKey)],
    )
  }
}

/** 一行的操作日志种子。 */
export interface OperateLogSeed {
  readonly id: number
  readonly action: string
  readonly bizId: number
  readonly subType: string
  readonly type: string
  readonly extra?: string | null
  readonly tenantId?: string | number
  readonly deleted?: number
  readonly userId?: number | null
  readonly userIp?: string | null
  readonly createTime?: string
}

/** 直接写行，避免测试通过被测接口准备夹具。 */
export async function insertOperateLogs(
  db: Db,
  rows: readonly OperateLogSeed[],
): Promise<void> {
  for (const row of rows) {
    await db.connection().query(
      `INSERT INTO system_operate_log
        (id, create_time, update_time, updater, creator, deleted, action, biz_id, extra,
         request_method, request_url, sub_type, tenant_id, trace_id, type, user_agent, user_id, user_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.createTime ?? '2026-11-01 10:00:00',
        row.createTime ?? '2026-11-01 10:00:00',
        row.userId ?? null,
        row.userId ?? null,
        row.deleted ?? 0,
        row.action,
        row.bizId,
        row.extra ?? null,
        null,
        null,
        row.subType,
        row.tenantId ?? 1,
        null,
        row.type,
        null,
        row.userId ?? null,
        row.userIp ?? null,
      ],
    )
  }
}

/** 一行的登录日志种子。`result` 是整数（0 = 成功），不是布尔。 */
export interface LoginLogSeed {
  readonly id: number
  readonly logType: number
  readonly result: number
  readonly username?: string | null
  readonly tenantId?: string | number
  readonly deleted?: number
  readonly userId?: number | null
  readonly createTime?: string
}

export async function insertLoginLogs(db: Db, rows: readonly LoginLogSeed[]): Promise<void> {
  for (const row of rows) {
    await db.connection().query(
      `INSERT INTO system_login_log
        (id, create_time, update_time, updater, creator, deleted, log_type, request_method,
         request_url, result, tenant_id, trace_id, user_agent, user_ip, username, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.createTime ?? '2026-11-01 10:00:00',
        row.createTime ?? '2026-11-01 10:00:00',
        row.userId ?? null,
        row.userId ?? null,
        row.deleted ?? 0,
        row.logType,
        null,
        null,
        row.result,
        row.tenantId ?? 1,
        null,
        null,
        null,
        row.username ?? null,
        row.userId ?? null,
      ],
    )
  }
}

/** 一行的 API 访问日志种子（`beginTime` / `endTime` / `duration` 必填）。 */
export interface ApiAccessLogSeed {
  readonly id: number
  readonly applicationName: string
  readonly resultCode: number
  readonly duration?: number
  readonly tenantId?: string | number
  readonly deleted?: number
  readonly userId?: number | null
  readonly createTime?: string
}

export async function insertApiAccessLogs(
  db: Db,
  rows: readonly ApiAccessLogSeed[],
): Promise<void> {
  for (const row of rows) {
    await db.connection().query(
      `INSERT INTO infra_api_access_log
        (id, create_time, update_time, updater, creator, deleted, application_name, begin_time,
         duration, end_time, operate_module, operate_name, operate_type, request_method,
         request_params, request_url, response_body, result_code, result_msg, tenant_id,
         trace_id, user_agent, user_ip, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.createTime ?? '2026-11-01 10:00:00',
        row.createTime ?? '2026-11-01 10:00:00',
        row.userId ?? null,
        row.userId ?? null,
        row.deleted ?? 0,
        row.applicationName,
        '2026-11-01 10:00:00',
        row.duration ?? 12,
        '2026-11-01 10:00:01',
        null,
        null,
        null,
        null,
        null,
        '/admin-api/system/user/page',
        null,
        row.resultCode,
        null,
        row.tenantId ?? 1,
        null,
        null,
        null,
        row.userId ?? null,
      ],
    )
  }
}

/** 一行的 API 错误日志种子（`processStatus` 0 = 未处理）。 */
export interface ApiErrorLogSeed {
  readonly id: number
  readonly applicationName: string
  readonly processStatus?: number
  readonly tenantId?: string | number
  readonly deleted?: number
  /**
   * `fetchPaths` 里点了两道用户关联（`user.*` 与 `processUser.*`），是两个**独立**的
   * 外键。这个字段早先缺失，于是种子里写了 `userId` 也被静默丢掉 —— 症状是
   * 「想验的格根本没被种上」，而断言照样绿。
   */
  readonly userId?: number | null
  readonly processUserId?: number | null
  readonly createTime?: string
}

export async function insertApiErrorLogs(
  db: Db,
  rows: readonly ApiErrorLogSeed[],
): Promise<void> {
  for (const row of rows) {
    await db.connection().query(
      `INSERT INTO infra_api_error_log
        (id, create_time, update_time, updater, creator, deleted, application_name,
         exception_class_name, exception_file_name, exception_line_number, exception_message,
         exception_method_name, exception_name, exception_root_cause_message, exception_stack_trace,
         exception_time, process_status, process_time, request_method, request_params, request_url,
         tenant_id, trace_id, user_agent, user_ip, user_id, process_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.createTime ?? '2026-11-01 10:00:00',
        row.createTime ?? '2026-11-01 10:00:00',
        null,
        null,
        row.deleted ?? 0,
        row.applicationName,
        'java.lang.IllegalStateException',
        'Demo.kt',
        42,
        '演示异常',
        'handle',
        'IllegalStateException',
        '演示异常',
        'at Demo.handle(Demo.kt:42)',
        '2026-11-01 10:00:00',
        row.processStatus ?? 0,
        null,
        null,
        '{}',
        '/admin-api/system/user/page',
        row.tenantId ?? 1,
        null,
        null,
        null,
        row.userId ?? null,
        row.processUserId ?? null,
      ],
    )
  }
}

/** 一行用户（`fetchPaths` 的 `user.*` 内联用）。 */
export async function insertUser(
  db: Db,
  row: { readonly id: number; readonly username: string; readonly nickname: string; readonly tenantId?: number },
): Promise<void> {
  await db.connection().query(
    `INSERT INTO system_users
      (id, create_time, update_time, updater, creator, tenant_id, remark, status, username,
       password, nickname, dept_id, email, mobile, sex, avatar, login_ip, login_date,
       current_area_id, detail_address, entry_date, id_card, nation, native_place,
       realname, work_no, user_type)
     VALUES (?, '2026-10-30 07:44:55', '2026-11-11 06:00:45', NULL, NULL, ?, NULL, 1, ?,
       '$2b$12$digest', ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 2)`,
    [row.id, row.tenantId ?? 1, row.username, row.nickname],
  )
}

/** 登录结果字典两行（`page-list` 把 `result` 翻成中文）。 */
export async function insertLoginResultDict(db: Db): Promise<void> {
  const rows: readonly (readonly [number, string, string])[] = [
    [1, '成功', '0'],
    [2, '失败', '1'],
  ]
  for (const [id, label, value] of rows) {
    await db.connection().query(
      `INSERT INTO system_dict_data
        (id, create_time, update_time, updater, creator, deleted, dict_type, label, value)
       VALUES (?, '2026-10-30 07:44:55', NULL, NULL, NULL, 0, 'system_login_result', ?, ?)`,
      [id, label, value],
    )
  }
}
