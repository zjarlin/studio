import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { SYSTEM_ENTITIES, grmModelOf } from '@zjarlin/entity-model/backend'
import {

  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'

/**
 * 六个夹具共用的**真 sql.js** 底座 —— 连的是 ts-grm，不是 TypeORM。
 *
 * ## 为什么夹具也得跟着换 ORM
 *
 * 迁移前三个夹具都是 `platform-db` 的 `sqljsDriver.connect()` + `db.setEntities(…)`
 * （TypeORM 元数据）。被测代码已经不再 import TypeORM，夹具若还绑着它会造成两种假象：
 *
 * 1. 「测试全绿」里有一半语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO system_menu …')` 成功并不证明
 *    `db.queries('SystemMenu')` 找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「功能包迁完了吗」是两件事。
 *
 * 所以这里照抄 `system-auth` / `system-post` / `system-tenant` 的夹具：
 * 真 `Context` + `root.plugin(Db, …)` + `registerModels()` + `ready()`，
 * 断言的是**被测服务手里那条连接**。
 *
 * ## 描述符从 `SYSTEM_ENTITIES` 投影，不在夹具里手写
 *
 * 手写列名会与装配层注册的那一份漂移，而漂移的症状是
 * 「service 在夹具里对、在真应用里 500」。生产路径上这 17 张表由
 * `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册（宿主 `backend-ts`）。
 *
 * `splitModelsOfDescriptors()` 会把 5 张**复合主键**边表（`role_menu_mapping` /
 * `system_user_role` / `system_user_dept` / `system_user_post` /
 * `system_user_preference`）登记描述符但跳过建模型 —— 与装配层逐字相同，
 * 所以夹具里那些表的读走 `db.selectsIn()` / `db.queriesIn()` 的差异也能被发现。
 */
export const SYSTEM_DESCRIPTORS: readonly ModelDescriptor[] = SYSTEM_ENTITIES.map(grmModelOf)

/** 夹具打开的一条连接 + 它的回收函数（`AppDatabase` 的测试版）。 */
export interface TestDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 用例里只关心「有一条 `Db`，用完要 `dispose()`」时的名字。
 *
 * 四个夹具（目录同步 / 菜单写 / 角色 / 部门）返回的 `XxxDatabase` 都是这个形状
 * 的别名 —— 用例不必知道自己是哪一份夹具，`afterEach` 的回收集合也只有一个元素类型。
 */
export type DatabaseHandle = TestDatabase

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm，然后建 `schema` 里的表。
 *
 * 五个顺序点都不能换（与 `system-auth` / `system-post` / `system-tenant` 同一份理由）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：表名 / 列名例外挂在**命名策略**上
 *    （`SystemUser → system_users`、`SystemConfig.key → config_key`），晚给会得到
 *    `no such table: system_user`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `tgm-ext: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃；
 * 5. 端口在构造时校验投影属性名（`tgm-ext/backend/query.ts`），所以建表必须
 *    在第一次 `db.queries()` 之前。
 */
export async function openTestDatabase(schema: string): Promise<TestDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(SYSTEM_DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(SYSTEM_DESCRIPTORS)
  db.registerModels('system-user-tests', models)
  await db.ready()
  for (const statement of schema.split(';')) {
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
 * 走夹具连接执行一条**参数化**语句，回 `{ rows }`。
 *
 * 返回 `{ rows }`（哪怕是纯写语句）有一个功利理由：夹具与用例里 60 多处写的是
 * `const result = await db.query(…)` 再取 `result.rows[0]`，形状不变就不必顺手
 * 重写读法 —— 迁移的判据是「夹具断言的东西没变」。新代码用 {@link rows} 更直接。
 *
 * 占位符风格从连接取（`$1` vs `?`）：调用方一律写 `?`。写死风格在换驱动之后
 * 会报 `42601 syntax error`，而那条报错离「调用方传错了风格」隔着驱动层
 * （`system-auth` 夹具的实测账）。
 */
export async function query<T extends object = Record<string, unknown>>(
  db: Db,
  text: string,
  params: readonly unknown[] = [],
): Promise<{ readonly rows: T[] }> {
  const result = await db.connection().query<T>(rewritePlaceholders(db, text), params)
  return { rows: result.rows }
}

/** 同 {@link query}，但只要行（不要 `{ rows }` 包装时用它）。 */
export async function rows<T extends object = Record<string, unknown>>(
  db: Db,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return (await query<T>(db, text, params)).rows
}

/** `?` → `$n`（只在连接用 numbered 风格时）；跳过单引号串里的 `?`。 */
function rewritePlaceholders(db: Db, text: string): string {
  const conn = db.connection()
  if (conn.placeholder !== 'numbered') return text
  let index = 0
  let out = ''
  let inString = false
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (char === "'") {
      // SQL 里的 `''` 是转义后的单引号，不是串的结束 —— 连读两个。
      if (inString && text[at + 1] === "'") {
        out += "''"
        at += 1
        continue
      }
      inString = !inString
      out += char
      continue
    }
    out += char === '?' && !inString ? `$${++index}` : char
  }
  return out
}
