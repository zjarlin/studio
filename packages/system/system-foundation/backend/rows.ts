/**
 * 数据库行 → 协议对象。
 *
 * 为什么单独一个文件：同一张表在 JVM 上由**两种**查询路径读出，输出的键集合不同
 * （`simple-list` / `get` 走 `allScalarFields()`，自定义分页走 `select(table)`），
 * 而「哪些键省略、哪些键写成 null」是前端按字段取值的依据。映射散在 service 里时，
 * 加一个可选列就会有一处漏写，症状是「列表有、详情没有」，排查方向会先指向 SQL。
 *
 * 两种形状**各写一遍**而不是「CRUD 形状 + 补齐字段」：后者只能把新增键追加在末尾，
 * 而 JVM 输出里 `deleted` 夹在 `createTime` 与 `colorType` 之间、`updaterId` /
 * `creatorId` 永远在最后。迁移期用 `diff` 对拍响应时，键顺序不同会把真正的
 * 「少了 remark」淹没在噪声里，所以这里把顺序也照抄下来（JSON 对象本身无序，
 * 这只是为了让对拍能一眼对齐）。
 */

import type {
  ConfigRow,
  ConfigView,
  DictDataAuditedView,
  DictDataRow,
  DictDataView,
  DictTypeAuditedView,
  DictTypeRow,
  DictTypeView,
} from './contract.ts'

/**
 * 时间列 → `yyyy-MM-dd HH:mm:ss`。
 *
 * 两种方言给出的形状不同，都要接住：
 * - sql.js 的 `TIMESTAMP` 是 TEXT，读回来就是原样的本地时间字符串；
 * - PostgreSQL 的 `timestamp without time zone` 会被 `pg` 解析成 `Date`（按**本地**
 *   时区解释字面量），所以用本地 getter 取回墙钟时间能与原值逐字对上。
 *
 * 平台 Jackson 的格式化器就是这个 pattern（`PlatformJackson.kt`），前端
 * `format-time` 也按它解析，改格式会让「最近更新」列整体错位。
 */
export function dateTimeText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null
    }
    const pad = (part: number): string => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} `
      + `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  if (typeof value === 'string') {
    return value
  }
  return String(value)
}

/**
 * `Long` → 十进制字符串。
 *
 * 所有编号读取都走 `CAST(... AS TEXT)`（见 `service.ts`）：`pg` 默认把 `int8`
 * 给成字符串，而 sql.js 会给成 JS number —— 19 位雪花编号（真库里有
 * `2080523674778288146`）超过 2^53，经过一次 number 就永久丢精度，
 * `get?id=` 再也查不回同一行。SQL 侧直接 CAST 成 TEXT，两种方言给出同一份精确原文。
 */
export function longText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('数据库返回的编号超出安全整数范围：读取路径必须用 CAST(... AS TEXT)')
    }
    return String(value)
  }
  return String(value)
}

/** `Int` → number；缺省 `null`。 */
export function intOf(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'number') {
    return Math.trunc(value)
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/** `Boolean`：PostgreSQL 直接给布尔，sql.js 给 0/1。 */
export function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  const text = String(value).trim().toLowerCase()
  return text === 't' || text === 'true' || text === '1'
}

/** 可空文本：`null` / `undefined` 都是 `null`（由调用方决定省略还是写 null）。 */
export function optionalText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  return String(value)
}

/** 非空文本列；`null` 在这里不可能出现，出现了也按空串兜底，避免整个列表 500。 */
function textOf(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function requireLong(value: unknown, column: string): string {
  const text = longText(value)
  if (text === null) {
    throw new Error(`数据库返回了空的 ${column}`)
  }
  return text
}

function requireTime(value: unknown, column: string): string {
  const text = dateTimeText(value)
  if (text === null) {
    throw new Error(`数据库返回了空的 ${column}`)
  }
  return text
}

/**
 * 字典数据的 CRUD 形状（`simple-list` / `get` / `list-by-condition`）。
 *
 * 没有 `deleted`、没有 `updater` / `creator`：Jimmer 的 `allScalarFields()` 不算
 * `@LogicalDeleted` 列与关联字段，`responseFetcher` 就取不到它们。
 */
export function dictDataView(row: DictDataRow): DictDataView {
  const updateTime = dateTimeText(row.update_time)
  const colorType = optionalText(row.color_type)
  const cssClass = optionalText(row.css_class)
  const remark = optionalText(row.remark)
  const sort = intOf(row.sort)
  return {
    id: requireLong(row.id, 'system_dict_data.id'),
    createTime: requireTime(row.create_time, 'system_dict_data.create_time'),
    ...(updateTime === null ? {} : { updateTime }),
    ...(colorType === null ? {} : { colorType }),
    ...(cssClass === null ? {} : { cssClass }),
    dictType: textOf(row.dict_type),
    label: textOf(row.label),
    ...(remark === null ? {} : { remark }),
    ...(sort === null ? {} : { sort }),
    status: intOf(row.status) ?? 0,
    value: textOf(row.value),
  }
}

/**
 * 整行形状（`page` / `type`）：`select(table)` 把逻辑删除列与两个关联一起取出来。
 *
 * 关联只加载主键时由 `IdOnlySerializerModifier` 写成裸 id 字符串，
 * `AssociationJsonCompatibility` 再补一对 `<关联>Id` 字段 —— **总是写，可为 null**，
 * 而 `updater` / `creator` 本身只在非 null 时才出现。两者不对称是实测结果，不是笔误。
 */
export function dictDataAuditedView(row: DictDataRow): DictDataAuditedView {
  const updateTime = dateTimeText(row.update_time)
  const updater = longText(row.updater)
  const creator = longText(row.creator)
  const colorType = optionalText(row.color_type)
  const cssClass = optionalText(row.css_class)
  const remark = optionalText(row.remark)
  const sort = intOf(row.sort)
  return {
    id: requireLong(row.id, 'system_dict_data.id'),
    createTime: requireTime(row.create_time, 'system_dict_data.create_time'),
    ...(updateTime === null ? {} : { updateTime }),
    ...(updater === null ? {} : { updater }),
    ...(creator === null ? {} : { creator }),
    deleted: intOf(row.deleted) ?? 0,
    ...(colorType === null ? {} : { colorType }),
    ...(cssClass === null ? {} : { cssClass }),
    dictType: textOf(row.dict_type),
    label: textOf(row.label),
    ...(remark === null ? {} : { remark }),
    ...(sort === null ? {} : { sort }),
    status: intOf(row.status) ?? 0,
    value: textOf(row.value),
    updaterId: updater,
    creatorId: creator,
  }
}

/** 字典类型的 CRUD 形状。 */
export function dictTypeView(row: DictTypeRow): DictTypeView {
  const updateTime = dateTimeText(row.update_time)
  const enumOutputMode = optionalText(row.enum_output_mode)
  const enumOutputPackage = optionalText(row.enum_output_package)
  const enumTargetModule = optionalText(row.enum_target_module)
  const ownerPackage = optionalText(row.owner_package)
  const remark = optionalText(row.remark)
  return {
    id: requireLong(row.id, 'system_dict_type.id'),
    createTime: requireTime(row.create_time, 'system_dict_type.create_time'),
    ...(updateTime === null ? {} : { updateTime }),
    ...(enumOutputMode === null ? {} : { enumOutputMode }),
    ...(enumOutputPackage === null ? {} : { enumOutputPackage }),
    ...(enumTargetModule === null ? {} : { enumTargetModule }),
    name: textOf(row.name),
    ...(ownerPackage === null ? {} : { ownerPackage }),
    ...(remark === null ? {} : { remark }),
    status: intOf(row.status) ?? 0,
    type: textOf(row.type),
  }
}

/** 字典类型的整行形状。 */
export function dictTypeAuditedView(row: DictTypeRow): DictTypeAuditedView {
  const updateTime = dateTimeText(row.update_time)
  const updater = longText(row.updater)
  const creator = longText(row.creator)
  const enumOutputMode = optionalText(row.enum_output_mode)
  const enumOutputPackage = optionalText(row.enum_output_package)
  const enumTargetModule = optionalText(row.enum_target_module)
  const ownerPackage = optionalText(row.owner_package)
  const remark = optionalText(row.remark)
  return {
    id: requireLong(row.id, 'system_dict_type.id'),
    createTime: requireTime(row.create_time, 'system_dict_type.create_time'),
    ...(updateTime === null ? {} : { updateTime }),
    ...(updater === null ? {} : { updater }),
    ...(creator === null ? {} : { creator }),
    deleted: intOf(row.deleted) ?? 0,
    ...(enumOutputMode === null ? {} : { enumOutputMode }),
    ...(enumOutputPackage === null ? {} : { enumOutputPackage }),
    ...(enumTargetModule === null ? {} : { enumTargetModule }),
    name: textOf(row.name),
    ...(ownerPackage === null ? {} : { ownerPackage }),
    ...(remark === null ? {} : { remark }),
    status: intOf(row.status) ?? 0,
    type: textOf(row.type),
    updaterId: updater,
    creatorId: creator,
  }
}

/**
 * 系统参数。
 *
 * 三种读路径形状相同：`infra_config` 没有逻辑删除列，`updater` / `creator`
 * 也不在 `allScalarFields()` 里 —— 真库 18 行的这两列都非空，但响应里一个都不出现。
 * 复制 Kotlin 时不要把这两列顺手带上（多出的键会让前端 `Object.keys` 派生的表单
 * 多出两个只读字段）。
 */
export function configView(row: ConfigRow): ConfigView {
  const updateTime = dateTimeText(row.update_time)
  const remark = optionalText(row.remark)
  return {
    id: requireLong(row.id, 'infra_config.id'),
    createTime: requireTime(row.create_time, 'infra_config.create_time'),
    ...(updateTime === null ? {} : { updateTime }),
    category: textOf(row.category),
    key: textOf(row.config_key),
    name: textOf(row.name),
    ...(remark === null ? {} : { remark }),
    type: intOf(row.type) ?? 0,
    visible: boolOf(row.visible),
    value: textOf(row.value),
  }
}
