/**
 * 字典与系统参数读侧的协议契约。
 *
 * 与 `system-area` 同一手法：**结构类型**描述数据库能力。区别是这里**直接指向
 * 真实类型**（`Pick<DbConnection, …>`）而不是手抄一份子集 —— 第一版手抄的
 * `FoundationDbConnection` 只声明了 `query` / `transaction`，于是读取路径永远是
 * 手写 SQL；而 TypeORM 的 `find` / `QueryBuilder` 签名（例如
 * `FindOptionsSelectByString<T>` 是可变 `string[]`）一旦手抄就会失真，
 * 真连接传不进来。契约要么指向真实类型，要么就会随库升级悄悄漂。
 *
 * 为什么可以 import `@zjarlin/platform-db/backend`（会带进 typeorm 的类型）：
 * `frontend/` 从不 import `backend/` —— 三个页面（参数配置、字典、岗位）只 import
 * `@zjarlin/system-api/system/…` 走 HTTP。`import type` 在 `verbatimModuleSyntax`
 * 下被完全擦除，不会进前端产物。
 */
import type { DbConnection, DbSession } from '@zjarlin/platform-db/backend'

/** 同一事务会话内的能力（`manager()` 与池上那次调用**同一会话**）。 */
export type FoundationDbSession = DbSession

/**
 * 本包需要的连接表面。
 *
 * `Pick` 三项而不是 `DbConnection` 整体：`query` / `setEntities` 不该出现在
 * 字典读侧的实现里 —— 少了这把刀，就没人会「顺手」再写一条 SQL 绕过实体。
 * （`system-user` 的写侧仍需 `query`，那里显式 `Pick` 上了。）
 */
export type FoundationDbConnection = Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>

/**
 * `system_dict_data` 的一行（原始列名）。
 *
 * 时间列写成 `unknown`：sql.js 的 `TIMESTAMP` 是 TEXT，PostgreSQL 的
 * `timestamp without time zone` 会被 pg 驱动解析成 `Date`。两种形状都要接住，
 * 由 `rows.ts` 的 `dateTimeText` 统一成 `yyyy-MM-dd HH:mm:ss`。
 */
export interface DictDataRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
  readonly color_type?: unknown
  readonly css_class?: unknown
  readonly dict_type: unknown
  readonly label: unknown
  readonly remark?: unknown
  readonly sort?: unknown
  readonly status: unknown
  readonly value: unknown
}

/** `system_dict_type` 的一行。 */
export interface DictTypeRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
  readonly enum_output_mode?: unknown
  readonly enum_output_package?: unknown
  readonly enum_target_module?: unknown
  readonly name: unknown
  readonly owner_package?: unknown
  readonly remark?: unknown
  readonly status: unknown
  readonly type: unknown
}

/** `infra_config` 的一行（该表没有 `deleted`）。 */
export interface ConfigRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly category: unknown
  readonly config_key: unknown
  readonly name: unknown
  readonly remark?: unknown
  readonly type: unknown
  readonly visible: unknown
  readonly value: unknown
}

/**
 * 「CRUD 形状」的字典数据：Jimmer `allScalarFields()` 的结果。
 *
 * 与「整行形状」的差别不是随手定的，而是 JVM 上两类查询路径的**真实输出差异**
 * （182 逐字实测，见 `docs/features/ts-backend-migration/migration-ledger.md`）：
 *
 * - CRUD 路径（`simpleList` / `findById` / `listByCondition`）走 `responseFetcher`
 *   = `allScalarFields()`，Jimmer 不把 `@LogicalDeleted` 的 `deleted` 与关联
 *   `updater` / `creator` 算进 scalar，因此**没有** `deleted`、没有审计字段；
 * - 自定义分页（`findDictDataPage` / `findDictDataByType`）是 `select(table)`，
 *   整行都取，于是带 `deleted` 与两个审计关联；关联只加载主键时由
 *   `IdOnlySerializerModifier` 写成裸 id 字符串，`AssociationJsonCompatibility`
 *   再补一对 `<关联>Id` 字段（**总是写**，可为 `null`）。
 *
 * 空值一律**省略键**（平台 Jackson 不写 null），`id` 一律十进制字符串（`Long`
 * 装了 `ToStringSerializer`），`sort` 是 number（`Int`）。
 */
export interface DictDataView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly colorType?: string
  readonly cssClass?: string
  readonly dictType: string
  readonly label: string
  readonly remark?: string
  readonly sort?: number
  readonly status: number
  readonly value: string
}

/** 整行形状的字典数据：多出 `deleted`、`updater` / `creator` 与 `*Id` 别名。 */
export interface DictDataAuditedView extends DictDataView {
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly updaterId: string | null
  readonly creatorId: string | null
}

/** CRUD 形状的字典类型。 */
export interface DictTypeView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly name: string
  readonly remark?: string
  readonly status: number
  readonly type: string
  readonly ownerPackage?: string
  readonly enumOutputMode?: string
  readonly enumOutputPackage?: string
  readonly enumTargetModule?: string
}

/** 整行形状的字典类型。 */
export interface DictTypeAuditedView extends DictTypeView {
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly updaterId: string | null
  readonly creatorId: string | null
}

/** 系统参数（`infra_config` 没有逻辑删除列，三种读路径形状相同）。 */
export interface ConfigView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly category: string
  readonly key: string
  readonly name: string
  readonly remark?: string
  readonly type: number
  readonly visible: boolean
  readonly value: string
}

/** 分页结果。`total` 是**字符串**：Kotlin `PageResult.total` 是 `Long`。 */
export interface FoundationPage<T> {
  readonly list: readonly T[]
  readonly total: string
}

/** 字典枚举生成的一个目标模块选项。 */
export interface DictJdbc2EnumTargetModuleOption {
  readonly value: string
  readonly label: string
  readonly ownerPackage: string
  readonly ownerPackages: readonly string[]
  readonly outputMode: string
  readonly outputPackage: string
}

/** `GET /system/dict-type/jdbc2enum-options` 的响应。 */
export interface DictJdbc2EnumOptions {
  readonly targetModules: readonly DictJdbc2EnumTargetModuleOption[]
  readonly ownerPackages: readonly string[]
  readonly outputPackages: readonly string[]
  readonly defaultOutputMode: string
  readonly defaultOutputPackage: string
}

/** 分页入参；`pageNo` / `pageSize` 已经过协议解析（缺省由路由补）。 */
export interface FoundationPageQuery {
  readonly pageNo: number
  readonly pageSize: number
}

/** 字典数据分页：`keyword` / `status` / `dictType` 三条件。 */
export interface DictDataPageQuery extends FoundationPageQuery {
  readonly keyword: string | null
  readonly status: number | null
  readonly dictType: string | null
}

/** 字典类型分页：`keyword` 搜 `name` / `type`，`dictType` 模糊搜 `type`。 */
export interface DictTypePageQuery extends FoundationPageQuery {
  readonly keyword: string | null
  readonly status: number | null
  readonly dictType: string | null
}

/**
 * 系统参数的列表条件（`page` / `simple-list` 共用）。
 *
 * 值保持**请求原文**，不在路由里解析：这一批条件由契约
 * `MODEL:systemConfig` 的 `queryFields` 驱动，而 Kotlin 的
 * `CrudQueryPredicates.values()` 会先按逗号切分、trim、丢空段，再交给
 * `QueryValueConverter.convertTo` 转成目标类型。真库实测 `?type=1,2` 只按 `1`
 * 过滤、`?visible=true,false` 只按 `true` 过滤、`?key=a&key=b` 只按 `a` 过滤 ——
 * 这三条都是「先切分、后转换」的顺序带来的。在路由里先转类型会把这三种载荷
 * 变成 400，于是同一个筛选框在 JVM 上正常、在 TS 上报错。
 */
export interface ConfigCondition {
  readonly category?: string
  readonly key?: string
  readonly name?: string
  readonly remark?: string
  readonly type?: string
  readonly visible?: string
  readonly value?: string
}

/**
 * 字典与系统参数的读侧能力。
 *
 * 只有读：写侧（`create` / `update` / `delete` / `delete-list` / `upsert` /
 * `export-excel`）尚未迁移，打过来仍是 404。理由写在 `route.ts` 头部 —— 写侧要
 * 连带 `SystemConfigCrudMutationImpl`（`type` 缺省补 2）与审计字段填充一起搬，
 * 半搬会让「新增能成、字段却与 JVM 不一致」这种故障比 404 更难排查。
 */
export interface FoundationApi {
  /** `GET /system/dict-data/simple-list`（及其五个别名）；**没有 ORDER BY**。 */
  dictDataSimpleList(): Promise<readonly DictDataView[]>
  /** `GET /system/dict-data/type?type=`；`sort ASC, id ASC`。 */
  dictDataByType(type: string): Promise<readonly DictDataAuditedView[]>
  /** `GET /system/dict-data/page`；`sort ASC, id ASC`。 */
  dictDataPage(query: DictDataPageQuery): Promise<FoundationPage<DictDataAuditedView>>
  /** `GET /system/dict-data/get?id=`；未命中返回 `null`（信封 `data: null`）。 */
  dictDataGet(id: string): Promise<DictDataView | null>
  /** `POST /system/dict-data/list-by-condition`；`id DESC`，字符串条件走 ilike。 */
  dictDataListByCondition(condition: Readonly<Record<string, unknown>>): Promise<readonly DictDataView[]>
  /** `GET /system/dict-type/simple-list`（及其五个别名）；**没有 ORDER BY**。 */
  dictTypeSimpleList(): Promise<readonly DictTypeView[]>
  /** `GET /system/dict-type/page`；`id DESC`。 */
  dictTypePage(query: DictTypePageQuery): Promise<FoundationPage<DictTypeAuditedView>>
  /** `GET /system/dict-type/get?id=`。 */
  dictTypeGet(id: string): Promise<DictTypeView | null>
  /** `POST /system/dict-type/list-by-condition`；`id DESC`。 */
  dictTypeListByCondition(condition: Readonly<Record<string, unknown>>): Promise<readonly DictTypeView[]>
  /** `GET /system/dict-type/jdbc2enum-options`。 */
  dictJdbc2EnumOptions(): Promise<DictJdbc2EnumOptions>
  /** `GET /infra/config/page`；`id DESC`。 */
  configPage(
    query: FoundationPageQuery,
    condition: ConfigCondition,
  ): Promise<FoundationPage<ConfigView>>
  /** `GET /infra/config/simple-list`（及其五个别名）；不带排序。 */
  configSimpleList(condition: ConfigCondition): Promise<readonly ConfigView[]>
  /** `POST /infra/config/list-by-condition`；`id DESC`。 */
  configListByCondition(condition: Readonly<Record<string, unknown>>): Promise<readonly ConfigView[]>
  /** `GET /infra/config/get?id=`。 */
  configGet(id: string): Promise<ConfigView | null>
  /** `GET /infra/config/get-value-by-key?key=`；回**数组**，未命中是 `[]`。 */
  configValuesByKey(key: string): Promise<readonly string[]>
}
