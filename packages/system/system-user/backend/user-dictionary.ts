/**
 * `/system/user` 用到的两个字典码：`value → label`，读侧与写侧共用一份。
 *
 * ## 为什么这里**复制**了 已删除的 `system-tenant/backend/tenant-dictionary.ts` 的形状
 *
 * 功能包之间不允许互相依赖（`studio/AGENTS.md` 的分包纪律），而
 * `@zjarlin/system-user-ui` 的依赖里没有 `@zjarlin/system-tenant-ui` —— 引入它会
 * 让「装用户模块」顺带装进租户模块的整条后端。两个字典码（`common_status` /
 * `system_user_sex`）与解析规则（静态目录 ∪ 库行）是**协议**的一部分，不是租户
 * 模块的私有知识，所以这里按 R1.2 的精神「同一能力只有一份实现」应该上移到
 * `system-api` —— 那是一轮的独立改动，本轮先就地复制并在台账记账。
 *
 * 两份的判据**必须逐字相同**：字典文案是用户可见的，一侧改了另一侧不改会出现
 * 「租户页显示关闭、用户页显示停用」。
 *
 * ## 为什么不能只查库
 *
 * 182 实测 `SELECT dict_type, value, label FROM system_dict_data` 只有三行
 * （`common_status` 的 0/1 与 `system_user_sex` 的 1）：
 *
 * ```
 *  common_status   | 0     | 关闭
 *  common_status   | 1     | 开启
 *  system_user_sex | 1     | 男
 * ```
 *
 * `system_user_sex` 的 `2=女` **一行都没有**，而 `sex = '2'` 的用户在响应里照样
 * 出 `"sex_dictText":"女"` —— JVM 的 `DictionaryLabelProviderImpl` 是
 * `staticLabels + databaseLabels`（库覆盖静态），静态那半来自
 * `DictionaryCatalog.kt` 的硬编码。只查库会让「女」静默消失，
 * 而那种缺陷在页面上只表现为一个空标签，极难关联到字典。
 */
import type { Db, OrmSession, QueryPort } from '@zjarlin/tgm-ext/backend'

/** 用户状态、角色状态、部门状态、岗位状态共用的字典码。 */
export const COMMON_STATUS_DICT = 'common_status'

/** 用户性别。 */
export const USER_SEX_DICT = 'system_user_sex'

/** `system_dict_data` 的模型名（`db.queries()` 的口径，不是表名）。 */
const DICT_DATA_MODEL = 'DictData'

/** `common_status` 的静态目录（`DictionaryCatalog.kt` 逐字）。 */
export const COMMON_STATUS_STATIC_LABELS: ReadonlyMap<string, string> = new Map([
  ['0', '关闭'],
  ['1', '开启'],
])

/** `system_user_sex` 的静态目录：真库里缺 `2=女`，那条只在这里。 */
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
 * 解析一个字典码的 `value → label`，**静态目录先铺、库行后覆盖**。
 *
 * 顺序与 JVM 的 `staticLabels + databaseLabels` 相同。`Map` 构造器保序，
 * 与字典序无关。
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
export function dictionaryPortOf(
  db: Pick<Db, 'queries'>,
): QueryPort<{ readonly value: unknown; readonly label: unknown }> {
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

/** `common_status` 的入口。 */
export function commonStatusLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(port, COMMON_STATUS_DICT, COMMON_STATUS_STATIC_LABELS)
}

/** `system_user_sex` 的入口。 */
export function userSexLabels(
  port: QueryPort<{ readonly value: unknown; readonly label: unknown }>,
): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(port, USER_SEX_DICT, USER_SEX_STATIC_LABELS)
}
