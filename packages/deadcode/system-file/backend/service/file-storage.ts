import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { placeholderOf } from '@zjarlin/tgm-ext/contract'
import type { DbConnection, Dialect, DbSession } from '@zjarlin/tgm-ext/backend'
import type { FileDbConnection } from '../contract.ts'

/**
 * 二进制对象存储。
 *
 * ## 为什么是裸 SQL 而不是 ORM
 *
 * 表里有 `bytea`（SQLite 是 `BLOB`）。`tgm-ext` 的 `DescriptorColumnType` 只有
 * `bigint / varchar / integer / boolean / simple-json / double precision` —— 没有
 * 二进制列，也没有「把一个 `Uint8Array` 绑成参数」的投影规则。为了这一张表去给
 * `entity-model` 加一个列类型，等于让低代码编辑器也认一个它演进不动的类型。
 *
 * 所以这一层走 `namedResultOf(await db.client().rawSql())`：两条语句、一份方言分支（只有函数名不同），
 * 与 `system-api` 的 `grmContractSource()` 用的是同一种处置思路 —— **数据库原语
 * 归驱动，业务判定归服务**。
 *
 * ## 为什么字节不进 `infra_file`
 *
 * Kotlin 侧有两个实现（`local` / `minio` / `pg`）都实现同一个 `ObjectStorage` SPI，
 * 表结构里 `path` 是对象键、`size` 是长度。TS 侧只落 PostgreSQL 这一个实现
 * （对应 `V20260808_150000__platform_object_storage.sql`），因为交付形态里
 * 没有第二个进程能持有本地目录。**语义不变**：`infra_file.path` 仍是对象键。
 */
export abstract class FileStorageService {
  /**
   * 创建或替换 `key` 对应的对象。
   *
   * ## 为什么第一个参数是**事务会话**
   *
   * Kotlin 侧是 `transaction { insertMetadata(); objectStorage.put(...) }` ——
   * 两个写在同一段里，`put` 抛错时元数据行跟着回滚。算上 PostgreSQL 这一个实现
   * （`platform_object_storage` 就在同一个库里），这条原子性是可以真的做到的；
   * 前提是两个写落在**同一条连接**上。给 `put` 一把池上连接就做不到：事务里的
   * 元数据行会先提交、`put` 另一个连接，回滚对后者无效。
   *
   * 所以签名收 `session`（与 `tgm-ext` 的 `queriesIn` / `deletesIn` 把会话放第一位
   * 是同一条约定），而不是让调用方在事务外调一个「池上 `put`」。
   *
   * 读侧（`read` / `readRange`）不收会话：文件内容端点没有事务边界，
   * 一次 `SELECT` 就是一次读。
   */
  abstract put(session: DbSession, key: string, bytes: Uint8Array): Promise<void>

  /** 读整段内容；不存在回 `null`。 */
  abstract read(key: string): Promise<Uint8Array | null>

  /**
   * 读闭区间 `[start, endInclusive]`；不存在回 `null`。
   *
   * 端点会先按行里的 `size` 判范围，所以这里不再做越界归一 —— 归一分散到两层时，
   * 「请求越界」与「对象缺尾巴」会给出同一个空结果，而它们的 HTTP 语义不同
   * （`416` vs `500`）。
   */
  abstract readRange(key: string, start: number, endInclusive: number): Promise<Uint8Array | null>

  /**
   * 删除；**确实删掉了**才回 `true`（Kotlin `delete(): Boolean` 是同一个语义）。
   *
   * 收 `session` 的理由同 {@link put}：Kotlin 的 `delete()` 把
   * `objectStorage.delete(path)` 与 `deleteById()` 放在同一个 `transaction` 里。
   */
  abstract delete(session: DbSession, key: string): Promise<boolean>
}

const TABLE = 'platform_object_storage'

/**
 * PostgreSQL / SQLite 的 `platform_object_storage` 实现。
 *
 * ## 两种方言只差三处，都在这里
 *
 * | 差异 | PostgreSQL | SQLite |
 * | --- | --- | --- |
 * | 占位符 | `$1` | `?` |
 * | 取子串 | `substring(content from $1 for $2)` | `substr(content, ?, ?)` |
 * | 时间函数 | `CURRENT_TIMESTAMP` | `CURRENT_TIMESTAMP`（同一个词，OK） |
 *
 * 三者都靠 `connection.dialect` 分支。**这是本仓唯一允许读方言的地方之一**
 * （另一处是 `tgm-ext` 的 `filter.ts`）：它渲染的是数据库原语，不是业务判据。
 *
 * ## 占位符不手写
 *
 * 用 `placeholderOf(connection.placeholder, index)`，与 `tgm-ext` 的写入口同一条规则
 * —— 手写 `$1` 在 sql.js 上直接是语法错，而那个错的位置是驱动内部，看不出根因。
 */
/** `substr` 的两种方言拼法；未交付方言显式拒绝，不回落 SQLite 写法。 */
function chunkExpressionOf(dialect: Dialect, offset: string, count: string): string {
  switch (dialect) {
    case 'postgres':
      return `substring(content from ${offset} for ${count})`
    case 'sqlite':
      return `substr(content, ${offset}, ${count})`
    default:
      throw new Error(`文件存储：方言 ${JSON.stringify(dialect)} 没有分段读取表达式`)
  }
}

@Single(FileStorageService)
export class PlatformFileStorageServiceImpl extends FileStorageService {
  constructor(@inject(GRM_DB) private readonly db: FileDbConnection) {
    super()
  }

  async put(session: DbSession, key: string, bytes: Uint8Array): Promise<void> {
    // `ON CONFLICT … DO UPDATE` 两种方言同一个写法（SQLite ≥ 3.24 起支持），
    // 所以 upsert 不需要分支。Kotlin 侧是 `ObjectStorage.put` = 「创建或替换」，
    // 语义一致：同一个 `path` 重传时覆盖旧字节，而不是报主键冲突。
    const connection = this.connection()
    const placeholders = [
      this.placeholder(connection, 1),
      this.placeholder(connection, 2),
      this.placeholder(connection, 3),
    ].join(', ')
    namedResultOf(await session.sql.rawSql(
      `INSERT INTO ${TABLE} (object_key, content, content_length, created_at, updated_at)`
      + ` VALUES (${placeholders}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      + ' ON CONFLICT (object_key) DO UPDATE SET'
      + ' content = excluded.content,'
      + ' content_length = excluded.content_length,'
      + ' updated_at = CURRENT_TIMESTAMP',
      [key, bytes, bytes.length],
    ))
  }

  async read(key: string): Promise<Uint8Array | null> {
    const connection = this.connection()
    const result = namedResultOf<{ content: unknown }>(await this.db.client().rawSql(
      `SELECT content FROM ${TABLE} WHERE object_key = ${this.placeholder(connection, 1)}`,
      [key],
    ))
    return bytesOf(result.rows[0]?.content)
  }

  async readRange(key: string, start: number, endInclusive: number): Promise<Uint8Array | null> {
    const connection = this.connection()
    const length = endInclusive - start + 1
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length <= 0) {
      return null
    }
    // 两种方言的子串函数名不同（`substring(x from a for b)` / `substr(x, a, b)`），
    // 这里只分支函数名，参数绑定完全一致。
    //
    // **编号按 SQL 的书写序**，不是按「语义顺序」：子串参数出现在 `SELECT` 里、
    // 键在 `WHERE` 里，所以子串是 1/2、键是 3。这一点只在**位置占位符**
    // （SQLite 的 `?`）上才看得出来：那里参数是**按出现顺序**绑的，
    // 按语义写成 `[key, start, length]` 会让 `substr` 拿到 `'k'`、
    // `WHERE object_key = 3` 永远不命中 —— 症状是 `readRange()` 对任何存在的
    // 对象都回 `null`（`文件内容不存在`），而 `read()` 一切正常。
    const offset = this.placeholder(connection, 1)
    const count = this.placeholder(connection, 2)
    const expression = chunkExpressionOf(connection.dialect, offset, count)
    const result = namedResultOf<{ chunk: unknown }>(await this.db.client().rawSql(
      `SELECT ${expression} AS chunk FROM ${TABLE} WHERE object_key = ${this.placeholder(connection, 3)}`,
      [start + 1, length, key],
    ))
    const row = result.rows[0]
    if (row === undefined) return null
    return bytesOf(row.chunk)
  }

  async delete(session: DbSession, key: string): Promise<boolean> {
    const connection = this.connection()
    const result = namedResultOf(await session.sql.rawSql(
      `DELETE FROM ${TABLE} WHERE object_key = ${this.placeholder(connection, 1)}`,
      [key],
    ))
    return result.rowCount > 0
  }

  private connection(): DbConnection {
    return this.db.connection()
  }

  /**
   * 一个占位符。
   *
   * 走 `tgm-ext` 的 `placeholderOf()`，**不手写**：`numbered` 风格要的是 `$1`
   * 而不是 `1`。手写那一版在 SQLite 上看不出问题（`?` 两边一样），但到 PostgreSQL
   * 上会生成 `VALUES (1, 2, 3, CURRENT_TIMESTAMP)` —— 一个「语法错在驱动内部」的
   * 故障，而它只在真库上现形（本仓的 sql.js 用例永远绿）。
   */
  private placeholder(connection: DbConnection, index: number): string {
    return placeholderOf(connection.placeholder, index)
  }
}

/**
 * `bytea` / `BLOB` 的读回值 → `Uint8Array`。
 *
 * | 驱动 | 读回的类型 |
 * | --- | --- |
 * | `pg` | `Buffer`（`Uint8Array` 子类） |
 * | `sql.js` | `Uint8Array` |
 *
 * 两种都是 `Uint8Array` 的子类型，所以这里只需判 `instanceof Uint8Array`。也接
 * `ArrayBuffer` 与 `number[]`：自定义驱动（将来接 `libsql` / `pglite`）两者都见过。
 * 拿不到字节时回 `null` 而不是空数组 —— 「对象不存在」与「对象是空的」是两种结果，
 * 后者在 `put` 时就被 `validateFileContentLength` 拒了。
 */
function bytesOf(value: unknown): Uint8Array | null {
  if (value === null || value === undefined) return null
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (Array.isArray(value)) return new Uint8Array(value as number[])
  return null
}
