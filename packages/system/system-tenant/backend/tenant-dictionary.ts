/**
 * 两个字典码的**取值 → 中文**，读侧与写侧共用一份。
 *
 * ## 为什么不能只查库
 *
 * `system_user_sex` 在真库里**一行都没有**（182 实测
 * `SELECT * FROM system_dict_data WHERE dict_type LIKE 'system_user%'` 回 0 行），
 * 而真实用户行照样出 `sex_dictText`。原因在 JVM：`DictionaryLabelProviderImpl` 是
 * `staticLabels + databaseLabels`（库覆盖静态），`system_user_sex` 的 `1=男 / 2=女`
 * 来自 `DictionaryCatalog.kt` 的硬编码。只查库会让「男」「女」静默消失。
 *
 * ## 为什么读侧与写侧必须共用这一个文件
 *
 * 写侧响应里的 `status_dictText` / `sex_dictText` 与 `get` 的取值规则**完全相同**
 * （查不到就整个键缺失，不是空串），但两者的键序不同。复制一份判据之后，
 * 「字典里加了一行」会让两个端点给出不同的中文 —— 而这种偏差在页面上看不出。
 *
 * ## 为什么收的是两个读端口而不是一个「连接」
 *
 * 读侧手里是池上的 `db.queries()`（每次响应查一次，看到的是当前快照）；
 * 写侧手里是**事务内**的 `db.queriesIn(session, …)`（写完立刻翻译状态，池上的
 * 端口在 PostgreSQL 上会看到事务外的快照 —— 那时同事务里刚改过的字典行读不到，
 * 响应里的 `status_dictText` 会是旧文案）。两者是同一个 `QueryPort<Row>` 类型，
 * 所以判据只有一份，差别只在「哪条连接上执行」。
 */
import type { Db, OrmSession, QueryPort } from '@zjarlin/tgm-ext/backend'

/** 租户与套餐的 `status`、联系人用户的 `status`；三个地方同一份字典。 */
export const COMMON_STATUS_DICT = 'common_status'

/** 联系人用户的 `sex`。 */
export const USER_SEX_DICT = 'system_user_sex'

/** `system_dict_data` 的模型名（`db.queries()` 的口径，不是表名）。 */
const DICT_DATA_MODEL = 'DictData'

/**
 * `common_status` 的静态目录（`DictionaryCatalog.kt` 逐字）。
 *
 * 库里通常有这两行（`V20260926_120003__dictionary_seed.sql`），但兜底不能省：
 * 迁移顺序、逻辑删除、或用户在字典管理页删掉一条之后，静态目录仍然给出中文。
 */
export const COMMON_STATUS_STATIC_LABELS: ReadonlyMap<string, string> = new Map([
  ['0', '关闭'],
  ['1', '开启'],
])

/** `system_user_sex` 的静态目录：真库里 0 行，`男/女` 只在这里。 */
export const USER_SEX_STATIC_LABELS: ReadonlyMap<string, string> = new Map([
  ['1', '男'],
  ['2', '女'],
])

/**
 * 字典行的两条判据：`dictType = ?` 且 `deleted = 0`。
 *
 * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件 ——
 * 库里有 `deleted = 2` 的行时它也算「没删」，而 `<> 1` 会把它排除掉。
 */
function dictFilters(dictType: string): readonly { kind: 'equals'; property: string; value: unknown }[] {
  return [
    { kind: 'equals', property: 'dictType', value: dictType },
    { kind: 'equals', property: 'deleted', value: 0 },
  ]
}

/**
 * 解析一个字典码的 `value → label`，**库优先、静态目录兜底**。
 *
 * 返回的 `Map` 是「静态目录先铺、库里的行后覆盖」—— 与 JVM 的
 * `staticLabels + databaseLabels` 同一顺序。`Map` 构造器保序，与字典序无关。
 */
export async function dictionaryLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
  dictType: string,
  fallback: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, string>> {
  const rows = await port.list({ filters: dictFilters(dictType) })
  return new Map([
    ...fallback,
    ...rows.map((row) => [String(row.value), String(row.label)] as const),
  ])
}

/** 池上的字典端口（读侧用）：每次调用新取一遍，看到的是当前快照。 */
export function dictionaryPortOf(db: Pick<Db, 'queries'>): QueryPort<{ readonly value: unknown; readonly label: unknown }> {
  return db.queries<{ readonly value: unknown; readonly label: unknown }>(
    DICT_DATA_MODEL,
    ['value', 'label'],
  )
}

/** 事务内的字典端口（写侧用）：语句落在 `session` 上，看得到本事务未提交的写。 */
export function dictionaryPortIn(
  db: Pick<Db, 'queriesIn'>,
  session: OrmSession,
): QueryPort<{ readonly value: unknown; readonly label: unknown }> {
  return db.queriesIn<{ readonly value: unknown; readonly label: unknown }>(
    session,
    DICT_DATA_MODEL,
    ['value', 'label'],
  )
}

/** `common_status`：读侧与写侧都只要这一个入口。 */
export function commonStatusLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(port, COMMON_STATUS_DICT, COMMON_STATUS_STATIC_LABELS)
}

/** `system_user_sex`：同上。 */
export function userSexLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(port, USER_SEX_DICT, USER_SEX_STATIC_LABELS)
}
