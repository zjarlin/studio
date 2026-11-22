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
 */
import { repoOf } from '@zjarlin/entity-model/backend'
import type { ProjectionColumn } from '@zjarlin/system-api/backend'
import type { EntityManager } from 'typeorm'

/** 租户与套餐的 `status`、联系人用户的 `status`；三个地方同一份字典。 */
export const COMMON_STATUS_DICT = 'common_status'

/** 联系人用户的 `sex`。 */
export const USER_SEX_DICT = 'system_user_sex'

/** `system_dict_data` 的实体元数据名与读写别名。 */
const DICT_DATA_ENTITY = 'DictData'
const DICT_ALIAS = 'dd'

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

/** 字典行的两列投影；读侧与写侧都走同一份 `readRows` 形状。 */
export const DICT_LABEL_COLUMNS: readonly ProjectionColumn[] = [
  { select: `${DICT_ALIAS}.value`, as: 'value' },
  { select: `${DICT_ALIAS}.label`, as: 'label' },
]

/**
 * 解析一个字典码的 `value → label`，**库优先、静态目录兜底**。
 *
 * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件。
 */
export async function dictionaryLabels(
  manager: EntityManager,
  dictType: string,
  fallback: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, string>> {
  const rows: readonly { readonly value: unknown; readonly label: unknown }[] = await repoOf(
    manager,
    DICT_DATA_ENTITY,
  )
    .createQueryBuilder(DICT_ALIAS)
    .select([])
    .addSelect(`${DICT_ALIAS}.value`, 'value')
    .addSelect(`${DICT_ALIAS}.label`, 'label')
    .where(`${DICT_ALIAS}.dictType = :dictType`, { dictType })
    .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 })
    .getRawMany()
  return new Map(
    [...fallback, ...rows.map((row) => [String(row.value), String(row.label)] as const)],
  )
}

/** `common_status`：读侧与写侧都只要这一个入口。 */
export function commonStatusLabels(manager: EntityManager): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(manager, COMMON_STATUS_DICT, COMMON_STATUS_STATIC_LABELS)
}

/** `system_user_sex`：同上。 */
export function userSexLabels(manager: EntityManager): Promise<ReadonlyMap<string, string>> {
  return dictionaryLabels(manager, USER_SEX_DICT, USER_SEX_STATIC_LABELS)
}
