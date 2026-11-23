/**
 * 字典与系统参数读侧的协议契约。
 *
 * 与 `system-post` / `system-tenant` 同一手法：**连接表面是 `Pick<Db, …>`**，
 * 而不是手抄一份子集。手抄的那一版（`query` / `transaction`）会让读取路径永远
 * 退化成手写 SQL；指向真实类型则「多了一个入口就多了一把刀」在类型层面立刻可见。
 *
 * 这份文件里除了连接表面与三个行形状之外**没有数据库词汇**：行形状的键是**模型
 * 属性名**（`dictType` / `colorType` / `key`），不是列名。列名由 `grm-db` 的命名
 * 策略给（`SystemConfig.key → config_key` 是全域唯一那条例外，写在
 * `entity-model/entities.ts` 的声明里，不该在业务包里再抄一遍）。
 */
import type { Db } from '@zjarlin/grm-db/backend'

/**
 * 本包需要的连接表面。
 *
 * 收窄到 `Pick` 而不是收整个 `Db`：这里**全是读**，`writes()` / `transaction()` /
 * `registerModels()` / `useDriver()` 出现在签名上就会有人「顺手」在字典读侧开个
 * 事务或再建一个模型。名单是**枚举**的，所以 `Db` 将来多一个入口时不会自动获得它。
 *
 * `queries` 是唯一的成员：六个 `simple-list` 别名、三条 `page`、三条 `get`、
 * 三条 `list-by-condition`、`jdbc2enum-options` 与 `get-value-by-key` 全都走它。
 * 写侧（`create` / `update` / `delete` / `delete-list` / `upsert`）尚未迁移，
 * 打过来仍是 404 —— 理由写在 `route.ts` 头部，那时才会需要第二、第三个成员。
 */
export type FoundationDbConnection = Pick<Db, 'queries'>

/**
 * `system_dict_data` 的一行（**模型属性名**，驼峰）。
 *
 * 时间列写成 `unknown`：sql.js 的 `TEXT` 原样回来，PostgreSQL 的 `timestamp` 会被
 * `pg` 解析成 `Date`。两种形状都要接住，由 `rows.ts` 的 `dateTimeText` 统一成
 * `yyyy-MM-dd HH:mm:ss`。
 *
 * `id` / `updater` / `creator` 是 `bigint`：`db.queries()` 对 `bigint` 属性自动
 * 投影成 `cast(<列> as text)`（见 `grm-db/backend/text.ts`），所以这里拿到的一定是
 * **精确十进制字符串**。迁移前那些 `CAST(d.id AS TEXT)` 手写投影连同理由一起删掉了，
 * 端口按描述符统一做，读侧与 `db.view()` 同一口径。
 */
export interface DictDataRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
  readonly colorType?: unknown
  readonly cssClass?: unknown
  readonly dictType: unknown
  readonly label: unknown
  readonly remark?: unknown
  readonly sort?: unknown
  readonly status: unknown
  readonly value: unknown
}

/** `system_dict_type` 的一行（属性名）。 */
export interface DictTypeRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly deleted?: unknown
  readonly enumOutputMode?: unknown
  readonly enumOutputPackage?: unknown
  readonly enumTargetModule?: unknown
  readonly name: unknown
  readonly ownerPackage?: unknown
  readonly remark?: unknown
  readonly status: unknown
  readonly type: unknown
}

/**
 * `infra_config` 的一行（该表没有 `deleted`）。
 *
 * `key` 的列名是 `config_key`：属性名与列名在这里**故意不同**。取属性名是为了与
 * 实体声明、与 `POST list-by-condition` 的入参、与 `db.queries()` 的 `properties`
 * 三处同源 —— 写列名就等于在业务包里复制一份命名例外。
 */
export interface ConfigRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly category: unknown
  readonly key: unknown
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
