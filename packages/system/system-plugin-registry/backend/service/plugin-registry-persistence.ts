import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 运行期插件条目（表 `runtime_plugin`）的读写端口。
 *
 * ## 为什么 SQL 在这里，而不在 `@zjarlin/plugin-loader`
 *
 * `plugin-loader` 只提供**变更的形状**（`EntryChange` / `EntryShape`）与判定
 * （`entryChangeKind` / `entryChangeRow`），它不认识数据库、不认识表名。
 * 「这次变更该写哪几列」是本功能的领域知识：表长什么样、哪种方言、要不要审计列。
 * 把 SQL 放进 `plugin-loader`，等于让一个浏览器也要 import 的模块拖着
 * `node:` 与方言分支。
 *
 * ## 写入契约：只有一条
 *
 * 市场每做一次安装/卸载/改配置，都会产出一条 `EntryChange`；本文件把它压成
 * **一行一次**的 upsert / delete。三种变更（`create` / `update` / `remove`）
 * 的判据在包里（`entryChangeKind`），这里只负责「按 kind 挑语句」——
 * 两边各写一份判据的结果必然是「界面说装好了、刷新后又没了」。
 *
 * ## 读回的配置是**用户输入**，不是解析结果
 *
 * `config` 列存的是市场提交的原始 JSON。不存 `schema.parse()` 的产物：
 * 默认值属于代码，落库会把「用户没写」永久固化成「用户写了」，
 * 于是明年改默认值时，所有老用户的旧默认值会跟着一起「被保留」。
 */

import type { EntryChange, EntryShape } from '@zjarlin/plugin-loader/shared'
import { entryChangeKind } from '@zjarlin/plugin-loader/shared'
import { placeholderOf } from '@zjarlin/tgm-ext/contract'
import type { Db } from '@zjarlin/tgm-ext/backend'

/** 表名。与两条迁移文件里的 `runtime_plugin` 逐字一致。 */
const TABLE = 'runtime_plugin'

/**
 * 本模块需要的连接面。
 *
 * 收窄到 `connection`：它只读写一张表，签名上出现 `writes` / `models` / `transaction`
 * 就等于给下一次「顺手加个事务」留了口子。与
 * `@zjarlin/config-center/backend` 的 `RuntimeConfigurationService` 收窄成
 * `Pick<Db, 'queries' | 'client'>` 同一条理由。
 */
export type PluginRegistryDbPort = Pick<Db, 'connection' | 'client'>

/** 一行的读回形状。 */
export interface PluginRegistryRow {
  readonly id: string
  readonly name: string
  /** 原始配置的 JSON 文本；`null` 表示「没有配置」。 */
  readonly config: string | null
  readonly enabled: number
  /** 展示顺序；同一分组内升序。 */
  readonly sort: number
}

/**
 * 落一行变更。
 *
 * `remove` 只按 `id` 删：把旧值写回去等于「删了又建」，而后端如果有默认值补齐，
 * 结果就是那条行永远删不掉（与包里 `entryChangeRow()` 的注释同一条理由）。
 *
 * 返回 `true` 表示这次真的改动了库；`remove` 命中 0 行时回 `false` ——
 * 那说明「界面上卸载了一个本来就没落库的条目」，是正常状态而不是错误
 * （例如插件在装的时候没成功，用户又点了卸载）。把它当错误会让面板弹一个
 * 用户无法处理的提示。
 */
export async function applyEntryChange(
  db: PluginRegistryDbPort,
  change: EntryChange,
): Promise<boolean> {
  // 「这次是哪种变更」只从 `entryChangeKind()` 取，不在本文件里再判一遍：
  // 两处判据的差别不会报错，只会让「界面说装好了、刷新后又没了」在两个入口
  // 之间随机出现。它的判据是 `options === undefined ⇒ remove`，
  // 所以走到 `upsertEntry` 时 `options` 一定存在（`!` 有据）。
  if (entryChangeKind(change) === 'remove') return await removeEntry(db, change.id)
  return await upsertEntry(db, change.id, change.options!)
}

/** 删一行；不存在时回 `false`。 */
export async function removeEntry(db: PluginRegistryDbPort, id: string): Promise<boolean> {
  const connection = db.connection()
  const result = namedResultOf(await db.client().rawSql(
    `DELETE FROM ${TABLE} WHERE id = ${placeholderOf(connection.placeholder, 1)}`,
    [id],
  ))
  return result.rowCount > 0
}

/**
 * 写一行（存在则覆盖）。
 *
 * `create_time` 只在插入时给：更新时不碰它，否则「这条什么时候装上的」会被
 * 最后一次改配置抹掉。`update_time` 每次都刷新。
 *
 * `ON CONFLICT … DO UPDATE` 两种方言同一个写法（SQLite ≥ 3.24 起支持，
 * 见 `system-file` 的 `PlatformFileStorageServiceImpl.put`），所以不分支。
 */
export async function upsertEntry(
  db: PluginRegistryDbPort,
  id: string,
  entry: EntryShape,
): Promise<boolean> {
  const connection = db.connection()
  const placeholders = [1, 2, 3, 4, 5].map((index) => placeholderOf(connection.placeholder, index))
  const result = namedResultOf(await db.client().rawSql(
    `INSERT INTO ${TABLE} (id, name, config, enabled, sort)`
    + ` VALUES (${placeholders[0]}, ${placeholders[1]}, ${placeholders[2]}, ${placeholders[3]}, ${placeholders[4]})`
    + ' ON CONFLICT (id) DO UPDATE SET'
    + ' name = excluded.name,'
    + ' config = excluded.config,'
    + ' enabled = excluded.enabled,'
    + ' sort = excluded.sort,'
    + ' update_time = CURRENT_TIMESTAMP',
    [
      id,
      entry.name,
      entry.config === undefined ? null : JSON.stringify(entry.config),
      // 省略 `enabled` 等价于 `true`（`EntryShape` 的约定），落成 1 而不是 NULL：
      // 「没写」在库里应该是一种确定值，否则读侧要记得判第三种情况。
      entry.enabled === false ? 0 : 1,
      entry.sort ?? 0,
    ],
  ))
  return result.rowCount > 0
}

/**
 * 读全部条目，按 `(sort, id)` 升序。
 *
 * 排序在这里做而不是让调用方排：`installBuiltIns()` 要按「用户上次看到的顺序」
 * 重装，而 `sort` 相同（都是默认 0）时必须有确定的次序 —— 让两次启动的安装顺序
 * 一致，否则「谁先装上」在并发依赖下会变成随机的。
 */
export async function listEntries(db: PluginRegistryDbPort): Promise<PluginRegistryRow[]> {
  const connection = db.connection()
  const result = namedResultOf<PluginRegistryRow>(await db.client().rawSql(
    `SELECT id, name, config, enabled, sort FROM ${TABLE} ORDER BY sort ASC, id ASC`,
  ))
  return result.rows
}

/**
 * 读回一个条目的**配置**。
 *
 * `null`（没有配置）与 `{}`（配置是空对象）是两种结果，所以这里回
 * `undefined` 而不是 `{}`：`installBuiltIns()` 把 `undefined` 传给
 * `createPluginEntry` 时，插件拿到的就是「没有配置」，与它第一次被装时一致。
 *
 * JSON 解析失败**抛错**而不是回落成空对象：那说明有人往这一列写了非 JSON，
 * 静默回落会让「插件起来了但配置全丢」看起来像插件自己的 bug。
 */
export function decodeEntryConfig(row: PluginRegistryRow): unknown {
  if (row.config === null) return undefined
  try {
    return JSON.parse(row.config) as unknown
  } catch {
    throw new Error(`runtime_plugin.config 不是合法 JSON：${row.id}`)
  }
}

/**
 * 一行 → 可以重建条目的形状。
 *
 * `enabled` 是 0 的行**不返回**：那是「用户关掉了它」的持久化形态，
 * 启动时不该把它装回来。留着这一列而不是删除整行，是为了「关掉再打开」
 * 不需要重新走一遍授权与远端加载。
 */
export function enabledEntries(rows: readonly PluginRegistryRow[]): Array<{
  readonly id: string
  readonly config: unknown
}> {
  return rows
    .filter((row) => row.enabled !== 0)
    .map((row) => ({ id: row.id, config: decodeEntryConfig(row) }))
}

/**
 * 把一份条目清单和库里的现状对齐，产出**要执行的变更**。
 *
 * 这是「启动时把上次装过的装回来」那一步的判据：不盲装（库里有、代码里已经没有的
 * 插件会被跳过并留一条告警，而不是抛错让整个宿主起不来），也不盲删
 * （代码里有、库里没有的只是「没装过」，不是错误）。
 *
 * 返回的 `orphaned` 是「库里有、这一版代码里没有」的 id：它们**不删**。
 * 自动删会让「临时卸掉一个功能包、装回去」变成数据丢失；清理是运维动作，
 * 应当由人来决定。
 */
export function planRestore(
  rows: readonly PluginRegistryRow[],
  knownIds: readonly string[],
): {
  readonly restore: ReadonlyArray<{ readonly id: string; readonly config: unknown }>
  readonly orphaned: readonly string[]
} {
  const known = new Set(knownIds)
  const restore: Array<{ id: string; config: unknown }> = []
  const orphaned: string[] = []
  for (const row of rows) {
    if (!known.has(row.id)) {
      orphaned.push(row.id)
      continue
    }
    if (row.enabled === 0) continue
    restore.push({ id: row.id, config: decodeEntryConfig(row) })
  }
  return { restore, orphaned }
}
