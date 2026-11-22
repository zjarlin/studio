/**
 * `/system/tenant` 与 `/system/tenant-package` 的读侧：六个 `SIMPLE_LIST` 别名、
 * `page`、`get`、`POST list-by-condition`。
 *
 * 对应 Kotlin 的**通用** CRUD 实现 `PersistentCrudOperations`（两个 Controller 都是
 * 纯 `CrudController<T>`，没有 `ServiceImpl` 覆盖、没有树能力），所以四个读端点
 * 走的是同一条 `queryFields` 路径 —— 与岗位相同、与角色/部门不同。
 *
 * ## 全部结论来自 182 实测，不从源码推
 *
 * 探针打 `wt-jvm-post:48097`（真 `application.jar` + 真 PG 库 `wt_dept_cmp`）：
 * `tenant-probe2/3/5/10~13/17/20~46.py`。直接读源码会得到四个**相反的**结论：
 *
 * | 直觉 | 实测 |
 * | --- | --- |
 * | `fetchPaths` 只列了 `contactUser.{id,nickname,realname,username}`，所以 `contactUser` 就四个字段 | **22 个标量**（`SystemUser` 的 `allScalarFields()` 减 `password`） |
 * | `menuIds` 的 `arrayItemType` 是 `integer`，所以是数字数组 | **十进制字符串数组**（`Long → String` 序列化器） |
 * | 字典查不到时写空串 | **整个键消失**（`status=9` 时行里没有 `status_dictText`） |
 * | `contactUserId` 是 `@IdView`，条件应该走 join | 条件走**原始外键列**；视图里取**关联对象的 id** |
 *
 * ## 键序是契约
 *
 * `JSON.stringify` 保序、对拍按字节比，所以下面每个 `*View` 函数的对象字面量顺序
 * 都必须保持。JVM 的顺序来自「`allScalarFields()` 按属性名字母序 + 关联按名字
 * 字母序追加 + `AssociationIdPropertyWriter` 追加 `<name>Id` + 字典翻译收尾」：
 *
 * ```
 * id, createTime, updateTime, accountCount, contactMobile, contactName, expireTime,
 * name, status, websites, contactUser, tenantPackage, contactUserId, tenantPackageId,
 * status_dictText
 * ```
 *
 * `updateTime` 之后紧跟 `accountCount` 是字母序的结果（`a` < `c` < `e` < `n` < `s` < `w`）。
 */
import { platformError } from '@zjarlin/platform-http/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  andCondition,
  type ConditionClause,
  countRows,
  dateTimeText,
  type EntityConditionSpec,
  entityConditions,
  type EntityScalar,
  optional,
  optionalInt,
  optionalText,
  parameterConditions,
  type ParameterConditions,
  type ProjectionColumn,
  type QueryFieldSpec,
  readRows,
} from '@zjarlin/system-api/backend'
import type {
  TenantContactUser,
  TenantPackagePage,
  TenantPackageView,
  TenantPage,
  TenantView,
} from '../shared/index.ts'

/**
 * 本模块只需要连接的这三项。
 *
 * 收窄到 `Pick` 而不是收整个 `DbConnection`：`query` / `setEntities` 出现在签名上
 * 就会有人「顺手」写一条裸 SQL —— 那正是本轮要消灭的东西。
 */
export type TenantDbConnection = Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>

/** 两个字典码：租户/套餐的 `status` 与联系人用户的 `sex`。 */
const COMMON_STATUS_DICT = 'common_status'
const USER_SEX_DICT = 'system_user_sex'

/** 实体元数据名（`@zjarlin/entity-model` 的 `EntitySchema.name`），不是表名。 */
const TENANT_ENTITY = 'SystemTenant'
const TENANT_PACKAGE_ENTITY = 'SystemTenantPackage'
const USER_ENTITY = 'SystemUser'
const DICT_DATA_ENTITY = 'DictData'

const TENANT_ALIAS = 't'
const PACKAGE_ALIAS = 'tp'
const USER_ALIAS = 'u'
const DICT_ALIAS = 'dd'

/**
 * `system_tenant` 的投影。
 *
 * 编号列 `CAST(... AS TEXT)`：`pg` 把 `bigint` 交成字符串（对），sql.js 交成 JS
 * `number`（超过 2^53 就丢精度）。只留 TS 侧的 `String(...)` 会在 PostgreSQL 上
 * 把 `"2080523674778288146"` 变成 `2080523674778288000`。
 *
 * `updater` / `creator` 不选：`fetchPaths` 里没有、`allScalarFields()` 不覆盖关联，
 * 实测响应里从不出现。
 *
 * `websites` / `menu_ids` 选原文（`getRawMany` 不经过元数据类型）：`pg` 把 `jsonb`
 * 交回 JS 数组、sql.js 交回 TEXT 字符串，两者都由本文件的解码函数归一。
 */
const TENANT_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(t.id AS TEXT)', as: 'id' },
  { select: 't.createTime', as: 'create_time' },
  { select: 't.updateTime', as: 'update_time' },
  { select: 't.accountCount', as: 'account_count' },
  { select: 't.contactMobile', as: 'contact_mobile' },
  { select: 't.contactName', as: 'contact_name' },
  { select: 't.expireTime', as: 'expire_time' },
  { select: 't.name', as: 'name' },
  { select: 't.status', as: 'status' },
  { select: 't.websites', as: 'websites' },
  // 外键原列：**条件**用它（`contactUserId=2` 命中），而视图里 `contactUserId`
  // 取关联对象的 id（外键悬空时是 `null`）。两件事分开，见 `TENANT_ENTITY_SPEC`。
  { select: 'CAST(t.contactUserId AS TEXT)', as: 'contact_user_id' },
  { select: 'CAST(t.packageId AS TEXT)', as: 'package_id' },
]

/**
 * `MODEL:tenant.queryFields`，顺序**逐字照抄契约**（契约快照
 * `R__lowcode_runtime_contract_lib_biz_system_tenant.sql`）。
 *
 * 顺序是可见行为：两个参数都非法时先报靠前的那个。实测
 * `?accountCount=abc&contactMobile=x` 报 `accountCount`（它在模板里排第一）。
 *
 * `contactUserId` / `tenantPackageId` 的 `errorName` 是 **`id`**：id 视图别名在
 * JVM 上报的是目标主键名（实测 `?contactUserId=abc` → `请求参数 id 格式错误`）。
 */
const TENANT_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'accountCount', column: 't.accountCount', kind: 'int', errorName: 'accountCount' },
  { parameter: 'contactMobile', column: 't.contactMobile', kind: 'like', errorName: 'contactMobile' },
  { parameter: 'contactName', column: 't.contactName', kind: 'like', errorName: 'contactName' },
  { parameter: 'contactUserId', column: 't.contactUserId', kind: 'long', errorName: 'id' },
  { parameter: 'expireTime', column: 't.expireTime', kind: 'datetime', errorName: 'expireTime' },
  { parameter: 'name', column: 't.name', kind: 'like', errorName: 'name' },
  { parameter: 'status', column: 't.status', kind: 'int', errorName: 'status' },
  { parameter: 'tenantPackageId', column: 't.packageId', kind: 'long', errorName: 'id' },
]

/**
 * `POST list-by-condition` 的判据表（Jimmer `buildCondition`）。
 *
 * 与 `queryFields` **不是同一条路径**：这里字符串一律 `ilike '%v%'`（不 trim）、
 * 非字符串 `eq`，而且 `id` / `createTime` / `updateTime` **参与过滤**（不看
 * `queryFields`）。
 *
 * `websites` 是 `@Serialized List<String>`：**有序等值**（`["a","b"]` ≠ `["b","a"]`，
 * `[1,1]` ≠ `[1]`），实现见 `system-api` 的 `jsonArrayEqualsClause`。实测
 * `{"websites":["conflict.test","shared.test"]}` 命中、顺序打乱回 0 行。
 *
 * `contactUserId` / `tenantPackageId` 在这里**不登记**：JVM 上它们是
 * `supportsEntityCondition()` 跳过的 id 视图，形状合法就什么都不做 —— 实测
 * `{"contactUserId":999999}` 回全部 12 行、`{"contactUserId":{"id":1}}` 也是全量。
 * 登记进 `ignored.long` 会变成 400（那条规则是「形状错了仍然 400」），
 * 而实测 `{"contactUserId":""}` 确实 400、`{"contactUserId":2}` 却是全量 ——
 * 两者的差别在 **`""` 走 Jackson 的 `Long` 强转失败、`2` 是合法 Long 后被跳过**，
 * 正好就是 `ignored.long` 的语义。所以它要在 `ignored` 里。
 */
const TENANT_ENTITY_SPEC: EntityConditionSpec = {
  scalars: {
    id: { column: 't.id', kind: 'long' },
    createTime: { column: 't.createTime', kind: 'datetime' },
    updateTime: { column: 't.updateTime', kind: 'datetime' },
    accountCount: { column: 't.accountCount', kind: 'int' },
    contactMobile: { column: 't.contactMobile', kind: 'text' },
    contactName: { column: 't.contactName', kind: 'text' },
    expireTime: { column: 't.expireTime', kind: 'datetime' },
    name: { column: 't.name', kind: 'text' },
    status: { column: 't.status', kind: 'int' },
    websites: { column: 't.websites', kind: 'jsonArray', element: 'string' },
  },
  ignored: {
    // id 视图别名：合法 `Long` 就跳过（`{"contactUserId":2}` 回全量），
    // 形状错了（`""` / 对象以外的标量）仍然是 400。
    contactUserId: 'long',
    tenantPackageId: 'long',
    // 单值关联：对象或 `null` 合法；裸 id（`{"contactUser":1}`）在 JVM 上是
    // `Cannot construct instance of …SystemUserDraft$Builder`，这里统一成中文 400。
    contactUser: 'association',
    tenantPackage: 'association',
    // 审计关联与实体关联同形。
    updater: 'association',
    creator: 'association',
  },
}

/**
 * 排序子句写**表限定的原始属性名**。
 *
 * 投影里 `id` 是 `CAST(t.id AS TEXT) AS id`，`ORDER BY id` 在两种方言里都优先解析成
 * 那个文本别名，数值序会变成字典序。同一个坑在部门、菜单、角色、岗位读侧都踩过。
 */
const TENANT_ORDER_BY_ID_DESC = [{ column: 't.id', direction: 'DESC' as const }]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * `pageSize` 的三个「不限」取值。
 *
 * `-1` 是平台约定；`0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage` 自己的判据
 * （`limit <= 0` 就不下发 `LIMIT`）。实测三者都回全量、`total` 是真实行数。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

interface TenantRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly account_count: unknown
  readonly contact_mobile: unknown
  readonly contact_name: unknown
  readonly expire_time: unknown
  readonly name: unknown
  readonly status: unknown
  readonly websites: unknown
  readonly contact_user_id: unknown
  readonly package_id: unknown
}

interface PackageRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly status: unknown
  readonly menu_ids: unknown
}

interface UserRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly avatar: unknown
  readonly detail_address: unknown
  readonly email: unknown
  readonly entry_date: unknown
  readonly id_card: unknown
  readonly login_date: unknown
  readonly login_ip: unknown
  readonly mobile: unknown
  readonly nation: unknown
  readonly native_place: unknown
  readonly nickname: unknown
  readonly realname: unknown
  readonly remark: unknown
  readonly sex: unknown
  readonly status: unknown
  readonly tenant_id: unknown
  readonly user_type: unknown
  readonly username: unknown
  readonly work_no: unknown
}

/** 六个 `SIMPLE_LIST` 别名共用的条件：全是字符串，解析在服务里做。 */
export type TenantConditions = ParameterConditions

/** 租户读侧。四个端点共用 {@link tenantRows} 一份投影，`total` 与列表就不会用两套 WHERE。 */
export class TenantReadService {
  constructor(private readonly db: TenantDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现，**没有 ORDER BY**。
   *
   * 六个别名是 `simple-list` / `list` / `list-all` / `list-by-condition`(GET) /
   * `list-simple` / `list-all-simple`，全部落到 `operations.simpleList(conditions)`。
   * 182 实测六条逐字节相同、行序是物理顺序（`2001, 2002`）—— 加 `ORDER BY`
   * 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
   *
   * `visitTenantId` 传 `null`：`system_tenant` **没有 `tenant_id` 列**，租户隔离
   * 维度就是它自己的主键。`PersistentCrudOperations` 的 `tenantIdProp == null`
   * 时直接返回 `null` 条件，所以这里返回**全部**租户 —— 顶栏切换器要靠这一条
   * 才看得到别的租户。实测 `?visit-tenant-id` 也不影响。
   */
  async findSimpleList(conditions: TenantConditions = {}): Promise<readonly TenantView[]> {
    const built = parameterConditions(conditions, TENANT_QUERY_FIELDS, null, this.dialect, '')
    const rows = await this.tenantRows((qb) => andCondition(qb, built))
    return this.tenantViewsOf(rows)
  }

  /**
   * `page` —— 通用 `PersistentCrudOperations.page`，条件与 `simple-list` 同一套。
   *
   * 分支顺序照抄 Jimmer 的 `fetchPage`，换顺序就换结果：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, MAX}` | 全量、`id DESC`、`total` = 行数 |
   * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize < -1` | 400（JVM 文案是 `offset is too big`，见下） |
   * | 4 | 其余 | `COUNT` + `LIMIT/OFFSET` |
   *
   * 第 3 支的文案是**唯一的有意偏离**：JVM 回 Jimmer 内部的英文
   * `offset is too big`，这里回 `分页范围非法`，与角色、部门、字典、岗位的既有口径
   * 一致 —— 六个模块各回一种文案比偏离本身更难排查（台账已记账）。
   */
  async findPage(
    pageNo: number,
    pageSize: number,
    conditions: TenantConditions = {},
  ): Promise<TenantPage> {
    const built = parameterConditions(conditions, TENANT_QUERY_FIELDS, null, this.dialect, '')
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.tenantRows((qb) => andCondition(qb, built), TENANT_ORDER_BY_ID_DESC)
      return { list: await this.tenantViewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await this.countOf(built))
    // `offset` 越过总数时仍然要给真实 `total`：前端拿它算总页数。同岗位读侧。
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      return { list: [], total }
    }
    const rows = await this.tenantRows(
      (qb) => andCondition(qb, built),
      TENANT_ORDER_BY_ID_DESC,
      { limit: pageSize, offset },
    )
    return { list: await this.tenantViewsOf(rows), total }
  }

  /**
   * `POST /system/tenant/list-by-condition`。
   *
   * 空体 / 空白体 / `null` / `{}` 都是「无条件」→ 全量、`id DESC`（182 实测四种
   * 输入逐字节相同）。
   */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly TenantView[]> {
    const built = entityConditions(condition, TENANT_ENTITY_SPEC, this.dialect)
    const rows = await this.tenantRows((qb) => andCondition(qb, built), TENANT_ORDER_BY_ID_DESC)
    return this.tenantViewsOf(rows)
  }

  /** `get?id=`：形状与列表行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string): Promise<TenantView | null> {
    const rows = await this.tenantRows(
      (qb) => qb.where('CAST(t.id AS TEXT) = :tenantId', { tenantId: id }),
      [],
      { limit: 1 },
    )
    const [view] = await this.tenantViewsOf(rows)
    return view ?? null
  }

  private get dialect(): string {
    return this.db.dialect
  }

  /**
   * 租户行的唯一读入口。
   *
   * 所有租户读都从这里出：投影、条件、排序、分页只有这一份实现，于是
   * 「`COUNT(*)` 与列表用了不同的 WHERE」「某个端点忘了 CAST id」在结构上不可能发生。
   */
  private tenantRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly { readonly column: string; readonly direction: 'ASC' | 'DESC' }[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<TenantRow[]> {
    return readRows<TenantRow>({
      manager: this.db.manager(),
      entity: TENANT_ENTITY,
      alias: TENANT_ALIAS,
      columns: TENANT_COLUMNS,
      where,
      order,
      ...(page === undefined ? {} : { page }),
    })
  }

  /** 与 {@link tenantRows} **同一份 WHERE** 的计数（这是 `page` 的 `total` 口径）。 */
  private countOf(built: ConditionClause): Promise<number> {
    return countRows({
      manager: this.db.manager(),
      entity: TENANT_ENTITY,
      alias: TENANT_ALIAS,
      where: (qb) => andCondition(qb, built),
    })
  }

  /**
   * 一批租户行 → 响应对象。
   *
   * 关联抓取**不做 JOIN**：`contact_user_id` / `package_id` 是
   * `ForeignKeyType.FAKE`（库里没有外键约束），`INNER JOIN` 会把指向已删用户的
   * 租户整行丢掉。所以先取 id 集合、再去目标表按 id 查一次、最后按 id 装配 ——
   * 与部门读侧的 `parentRows()` / `personInChargeRows()` 同一手法。
   */
  private async tenantViewsOf(rows: readonly TenantRow[]): Promise<readonly TenantView[]> {
    if (rows.length === 0) {
      return []
    }
    // 两张字典各查一次（不是每行一次）：`common_status` 与 `system_user_sex`。
    // 静态目录兜底在 `statusLabels` / `sexLabels` 内部完成。
    const [statusLabels, sexLabels, contactUsers, packages] = await Promise.all([
      this.statusLabels(),
      this.sexLabels(),
      this.contactUsersOf(rows),
      this.packagesOf(rows),
    ])
    return rows.map((row) => tenantViewOf(row, statusLabels, sexLabels, contactUsers, packages))
  }

  /** `contactUser` 的 id 集合（去重、丢掉 `null`）→ 用户行。 */
  private contactUsersOf(rows: readonly TenantRow[]): Promise<ReadonlyMap<string, UserRow>> {
    return this.usersByIds(rows.map((row) => optionalText(row.contact_user_id)))
  }

  /**
   * `tenantPackage` 的 id 集合 → 套餐行。
   *
   * 注意这里抓的是**关联对象**，条件路径不经过它 —— `?tenantPackageId=` 直接用
   * `system_tenant.package_id` 原列（实测 `?package_id` 悬空时视图里
   * `tenantPackageId` 是 `null`，但条件仍按原列命中）。
   */
  private packagesOf(rows: readonly TenantRow[]): Promise<ReadonlyMap<string, PackageRow>> {
    const ids = [...new Set(rows.map((row) => optionalText(row.package_id))
      .filter((id): id is string => id !== undefined))]
    if (ids.length === 0) {
      return Promise.resolve(new Map())
    }
    return readRows<PackageRow>({
      manager: this.db.manager(),
      entity: TENANT_PACKAGE_ENTITY,
      alias: PACKAGE_ALIAS,
      columns: PACKAGE_COLUMNS,
      where: (qb) => qb.where(`CAST(${PACKAGE_ALIAS}.id AS TEXT) IN (:...packageIds)`, { packageIds: ids }),
    }).then((found) => new Map(found.map((row) => [String(row.id), row])))
  }

  /** 一批用户 id → 用户行（`SystemUser` 全标量减 `password`）。 */
  private usersByIds(ids: readonly (string | undefined)[]): Promise<ReadonlyMap<string, UserRow>> {
    const unique = [...new Set(ids.filter((id): id is string => id !== undefined))]
    if (unique.length === 0) {
      return Promise.resolve(new Map())
    }
    return readRows<UserRow>({
      manager: this.db.manager(),
      entity: USER_ENTITY,
      alias: USER_ALIAS,
      columns: USER_COLUMNS,
      where: (qb) => qb.where(`CAST(${USER_ALIAS}.id AS TEXT) IN (:...userIds)`, { userIds: unique }),
    }).then((rows) => new Map(rows.map((row) => [String(row.id), row])))
  }

  /**
   * 解析一批字典码的 `value → label`，**库优先、静态目录兜底**。
   *
   * 静态目录不能省：`system_user_sex` 在真库里**一行都没有**（实测
   * `SELECT * FROM system_dict_data WHERE dict_type LIKE 'system_user%'` 回 0 行），
   * 它的 `男/女` 来自 `DictionaryCatalog.kt` 的硬编码。JVM 的
   * `DictionaryLabelProviderImpl` 是两个来源合并（`staticLabels + databaseLabels`，
   * 库覆盖静态），只查库会让真实用户行缺 `sex_dictText`。
   *
   * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件。
   */
  private async dictionaryLabels(
    dictType: string,
    fallback: ReadonlyMap<string, string>,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await readRows<{ value: unknown; label: unknown }>({
      manager: this.db.manager(),
      entity: DICT_DATA_ENTITY,
      alias: DICT_ALIAS,
      columns: [
        { select: `${DICT_ALIAS}.value`, as: 'value' },
        { select: `${DICT_ALIAS}.label`, as: 'label' },
      ],
      where: (qb) => qb
        .where(`${DICT_ALIAS}.dictType = :dictType`, { dictType })
        .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 }),
    })
    return new Map([...fallback, ...rows.map((row) => [String(row.value), String(row.label)] as const)])
  }

  private statusLabels(): Promise<ReadonlyMap<string, string>> {
    return this.dictionaryLabels(COMMON_STATUS_DICT, COMMON_STATUS_STATIC_LABELS)
  }

  private sexLabels(): Promise<ReadonlyMap<string, string>> {
    return this.dictionaryLabels(USER_SEX_DICT, USER_SEX_STATIC_LABELS)
  }
}

/**
 * `common_status` 的静态目录（`DictionaryCatalog.kt` 逐字）。
 *
 * 库里通常有这两行（`V2026…__system_dict_initial_data.sql`），但兜底不能省：
 * 迁移顺序、逻辑删除、或用户在字典管理页删掉一条之后，静态目录仍然给出中文。
 * 库里有值时**覆盖**这里（JVM 是 `staticLabels + databaseLabels`）。
 */
const COMMON_STATUS_STATIC_LABELS: ReadonlyMap<string, string> = new Map([
  ['0', '关闭'],
  ['1', '开启'],
])

/** `system_user_sex` 的静态目录：真库里 0 行，`男/女` 只在这里。 */
const USER_SEX_STATIC_LABELS: ReadonlyMap<string, string> = new Map([
  ['1', '男'],
  ['2', '女'],
])

/**
 * 套餐的投影。`page` / 六别名 / `get` / 关联装配共用这一份。
 *
 * `menu_ids` 选原文：`@Serialized List<Long>` 在响应里是**十进制字符串数组**，
 * 解码在 {@link menuIdsOf} 一处完成。
 */
const PACKAGE_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(tp.id AS TEXT)', as: 'id' },
  { select: 'tp.createTime', as: 'create_time' },
  { select: 'tp.updateTime', as: 'update_time' },
  { select: 'tp.name', as: 'name' },
  { select: 'tp.remark', as: 'remark' },
  { select: 'tp.status', as: 'status' },
  { select: 'tp.menuIds', as: 'menu_ids' },
]

/**
 * 用户的投影：`allScalarFields()` 减 `excludePaths` 里的 `password`。
 *
 * 二十二个标量一个不能少 —— 联系人的形状是「全标量、`null` 即缺键」，少投影一列
 * 不会报错，只会让某个真实用户填过的字段在响应里静默消失。
 *
 * 与部门读侧的 `USER_COLUMNS` 同形（那边是负责人）。两个包各存一份是刻意的：
 * 功能包之间不允许互相依赖，而这一份的**键序**是响应契约的一部分，共用一份会让
 * 某个模块顺手改顺序时另一个模块静默变形。
 */
const USER_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(u.id AS TEXT)', as: 'id' },
  { select: 'u.createTime', as: 'create_time' },
  { select: 'u.updateTime', as: 'update_time' },
  { select: 'u.avatar', as: 'avatar' },
  { select: 'u.detailAddress', as: 'detail_address' },
  { select: 'u.email', as: 'email' },
  { select: 'u.entryDate', as: 'entry_date' },
  { select: 'u.idCard', as: 'id_card' },
  { select: 'u.loginDate', as: 'login_date' },
  { select: 'u.loginIp', as: 'login_ip' },
  { select: 'u.mobile', as: 'mobile' },
  { select: 'u.nation', as: 'nation' },
  { select: 'u.nativePlace', as: 'native_place' },
  { select: 'u.nickname', as: 'nickname' },
  { select: 'u.realname', as: 'realname' },
  { select: 'u.remark', as: 'remark' },
  { select: 'u.sex', as: 'sex' },
  { select: 'u.status', as: 'status' },
  { select: 'CAST(u.tenantId AS TEXT)', as: 'tenant_id' },
  { select: 'u.userType', as: 'user_type' },
  { select: 'u.username', as: 'username' },
  { select: 'u.workNo', as: 'work_no' },
]

/**
 * 一行 `system_tenant` → 响应里的租户对象。
 *
 * 三条判据都来自实测：
 *
 * 1. **可空标量为 `NULL` 时键整个不出现**（Jimmer `NON_NULL` 序列化）。实测
 *    `id=2002`（`accountCount` / `contactMobile` / `expireTime` 全 `NULL`）只有
 *    9 个键；`websites` 是 `[]` 时键在、值是空数组。
 * 2. **`status_dictText` 查不到这个取值时也不出现**：把 `status` 改成 `9` 之后
 *    报文里没有这个键 —— 不是空串。与 `/system/post` 那边「查不到写空串」相反。
 * 3. **`contactUserId` / `tenantPackageId` 恒在、值可为 `null`**：它们是
 *    `AssociationIdPropertyWriter` 的出口（`associated?.id`），只要关联被 fetch 过
 *    就写。外键指向不存在的行时也是 `null`（取的是**关联对象的 id**，不是原列）。
 */
function tenantViewOf(
  row: TenantRow,
  statusLabels: ReadonlyMap<string, string>,
  sexLabels: ReadonlyMap<string, string>,
  contactUsers: ReadonlyMap<string, UserRow>,
  packages: ReadonlyMap<string, PackageRow>,
): TenantView {
  const status = Number(row.status)
  const contactUserId = optionalText(row.contact_user_id)
  const packageId = optionalText(row.package_id)
  const contactUser = contactUserId === undefined ? undefined : contactUsers.get(contactUserId)
  const tenantPackage = packageId === undefined ? undefined : packages.get(packageId)
  const statusLabel = statusLabels.get(String(status))
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('accountCount', optionalInt(row.account_count)),
    ...optional('contactMobile', optionalText(row.contact_mobile)),
    ...optional('contactName', optionalText(row.contact_name)),
    ...optional('expireTime', dateTimeText(row.expire_time)),
    name: String(row.name),
    status,
    ...optional('websites', textArrayOf(row.websites)),
    ...optional('contactUser', contactUser === undefined ? undefined : contactUserOf(contactUser, sexLabels, statusLabels)),
    ...optional('tenantPackage', tenantPackage === undefined ? undefined : packageViewOf(tenantPackage, statusLabels)),
    // 恒在：取关联对象的 id，关联没抓到（外键悬空）时 `null`。
    contactUserId: contactUser === undefined ? null : String(contactUser.id),
    tenantPackageId: tenantPackage === undefined ? null : String(tenantPackage.id),
    ...optional('status_dictText', statusLabel),
  }
}

/**
 * 一行套餐 → 响应里的套餐对象。
 *
 * 键序实测 `id, createTime, updateTime, name, remark, status, menuIds, status_dictText`
 * —— `menuIds` **排在 `status` 之后**，不是字母序的位置（`@Serialized` 属性在
 * Jimmer 里排在普通标量之后）。这一处与角色的 `dataScopeDeptIds`（`Set<Long>`，
 * 排在字母序位置）不同；两处都是真 JVM 报文，照抄各自的位置，不要「统一一下」。
 */
function packageViewOf(row: PackageRow, statusLabels: ReadonlyMap<string, string>): TenantPackageView {
  const status = Number(row.status)
  const statusLabel = statusLabels.get(String(status))
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    name: String(row.name),
    ...optional('remark', optionalText(row.remark)),
    status,
    ...optional('menuIds', menuIdsOf(row.menu_ids)),
    ...optional('status_dictText', statusLabel),
  }
}

/**
 * 一行用户 → 响应里的联系人对象。
 *
 * 键序实测 `id, createTime, updateTime, avatar, detailAddress, email, entryDate,
 * idCard, loginDate, loginIp, mobile, nation, nativePlace, nickname, realname,
 * remark, sex, status, tenantId, userType, username, workNo, sex_dictText,
 * status_dictText`。
 *
 * 两个字典键分别来自 `@Dict("system_user_sex")` 与 `@Dict("common_status")`，
 * 都遵循「查不到就不出现」。`currentArea` **不在**这里：它是关联，
 * `allScalarFields()` 不覆盖。
 */
function contactUserOf(
  row: UserRow,
  sexLabels: ReadonlyMap<string, string>,
  statusLabels: ReadonlyMap<string, string>,
): TenantContactUser {
  const status = Number(row.status)
  const sex = optionalText(row.sex)
  const sexLabel = sex === undefined ? undefined : sexLabels.get(sex)
  const statusLabel = statusLabels.get(String(status))
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    ...optional('avatar', optionalText(row.avatar)),
    ...optional('detailAddress', optionalText(row.detail_address)),
    ...optional('email', optionalText(row.email)),
    ...optional('entryDate', dateOnlyText(row.entry_date)),
    ...optional('idCard', optionalText(row.id_card)),
    ...optional('loginDate', dateTimeText(row.login_date)),
    ...optional('loginIp', optionalText(row.login_ip)),
    ...optional('mobile', optionalText(row.mobile)),
    ...optional('nation', optionalText(row.nation)),
    ...optional('nativePlace', optionalText(row.native_place)),
    ...optional('nickname', optionalText(row.nickname)),
    ...optional('realname', optionalText(row.realname)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sex', sex),
    status,
    ...optional('tenantId', optionalText(row.tenant_id)),
    userType: Number(row.user_type),
    username: String(row.username),
    ...optional('workNo', optionalText(row.work_no)),
    ...optional('sex_dictText', sexLabel),
    ...optional('status_dictText', statusLabel),
  }
}

/**
 * `@Serialized List<String>` 的原文 → 字符串数组。
 *
 * 两种方言交回的形状不同：`pg` 把 `jsonb` 解析成 JS 数组（元素已是字符串，
 * 或者库里存了数字/布尔时的原生类型），sql.js 交回 TEXT 字符串（要自己 parse）。
 *
 * 坏 JSON 折成 `undefined`（键消失）而不是空数组：`websites` 是 `[]` 时键**在**，
 * 把坏值也折成 `[]` 会让「这个租户没有任何站点」与「这行数据坏了」在前端同形。
 *
 * 元素不是字符串时 `String(...)` 归一：库里有存量 `[1]` 这种值（实测可行），
 * JVM 侧 `List<String>` 反序列化同样会把它读成 `"1"`。
 */
function textArrayOf(value: unknown): readonly string[] | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const parsed = jsonArrayValueOf(value)
  return parsed === undefined ? undefined : parsed.map((element) => String(element))
}

/**
 * `@Serialized List<Long>` 的原文 → **十进制字符串数组**。
 *
 * 库里是 `jsonb` 数字数组，但 Jimmer 的 `@Serialized List<Long>` 走平台
 * `Long → String` 序列化器，所以响应里是 `["1","2","5",…]`。前端
 * `TenantPackageVO.menuIds: number[]` 直接 `Number()` 就能用（19 位以内安全），
 * **不要**为了「类型对齐」把它改成数字数组。
 *
 * 走字符串而不是 `Number(...)` 的另一个理由：19 位菜单编号转成 double 会丢精度。
 */
function menuIdsOf(value: unknown): readonly string[] | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const parsed = jsonArrayValueOf(value)
  return parsed === undefined ? undefined : parsed.map((element) => String(element))
}

/** `jsonb` 列 → JS 数组；两种方言 + 坏值归一都在这一处。 */
function jsonArrayValueOf(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) {
    return value
  }
  if (typeof value !== 'string') {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * 日期列（`entry_date`）→ `yyyy-MM-dd`。
 *
 * 这一列在 Kotlin 侧是 `LocalDate`（没有时间部分），所以**不能**复用
 * `dateTimeText`：那会给 `2024-03-04` 补一个 `00:00:00`，与 JVM 报文
 * （实测 `"entryDate":"2024-03-04"`）不一致。
 */
function dateOnlyText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number): string => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value))
  return match === null ? String(value) : match[1] ?? String(value)
}

/**
 * 套餐的读侧：`page` / 六个别名 / `get` / `POST list-by-condition`。
 *
 * 与租户同一套结构，两处差别是实测出来的：
 *
 * 1. **`page` 上 `remark` 是 `EQ`**（契约 `queryFields` 写的是 `EQ`），而
 *    `POST list-by-condition` 上字符串一律 `ilike`。实测
 *    `page?remark=小功` 回 **0 行**、`page?remark=小功能` 回 1 行；而
 *    `{"remark":"小功"}` 回 1 行。
 * 2. **`menuIds` 参与 `list-by-condition` 的有序等值**，`queryFields` 里没有它
 *    （契约 `queryFields` 只有 `name` / `remark` / `status`）。
 */
export class TenantPackageReadService {
  constructor(private readonly db: TenantDbConnection) {}

  /** 六个 `SIMPLE_LIST` 别名：同一份实现、**没有 ORDER BY**。实测六条逐字节相同。 */
  async findSimpleList(conditions: TenantConditions = {}): Promise<readonly TenantPackageView[]> {
    const built = parameterConditions(conditions, PACKAGE_QUERY_FIELDS, null, this.dialect, '')
    const rows = await this.packageRows((qb) => andCondition(qb, built))
    return this.packageViewsOf(rows)
  }

  /** `page`：分支顺序与租户 `page` 相同（那份注释在这里同样成立）。 */
  async findPage(
    pageNo: number,
    pageSize: number,
    conditions: TenantConditions = {},
  ): Promise<TenantPackagePage> {
    const built = parameterConditions(conditions, PACKAGE_QUERY_FIELDS, null, this.dialect, '')
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.packageRows(
        (qb) => andCondition(qb, built),
        [{ column: 'tp.id', direction: 'DESC' }],
      )
      return { list: await this.packageViewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await countRows({
      manager: this.db.manager(),
      entity: TENANT_PACKAGE_ENTITY,
      alias: PACKAGE_ALIAS,
      where: (qb) => andCondition(qb, built),
    }))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      return { list: [], total }
    }
    const rows = await this.packageRows(
      (qb) => andCondition(qb, built),
      [{ column: 'tp.id', direction: 'DESC' }],
      { limit: pageSize, offset },
    )
    return { list: await this.packageViewsOf(rows), total }
  }

  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly TenantPackageView[]> {
    const built = entityConditions(condition, PACKAGE_ENTITY_SPEC, this.dialect)
    const rows = await this.packageRows(
      (qb) => andCondition(qb, built),
      [{ column: 'tp.id', direction: 'DESC' }],
    )
    return this.packageViewsOf(rows)
  }

  async findOne(id: string): Promise<TenantPackageView | null> {
    const rows = await this.packageRows(
      (qb) => qb.where('CAST(tp.id AS TEXT) = :packageRecordId', { packageRecordId: id }),
      [],
      { limit: 1 },
    )
    const [view] = await this.packageViewsOf(rows)
    return view ?? null
  }

  private get dialect(): string {
    return this.db.dialect
  }

  private packageRows(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly { readonly column: string; readonly direction: 'ASC' | 'DESC' }[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<PackageRow[]> {
    return readRows<PackageRow>({
      manager: this.db.manager(),
      entity: TENANT_PACKAGE_ENTITY,
      alias: PACKAGE_ALIAS,
      columns: PACKAGE_COLUMNS,
      where,
      order,
      ...(page === undefined ? {} : { page }),
    })
  }

  /**
   * 字典查询与租户共用同一段实现，但**实例不同**：两个 Service 各自持有
   * `TenantDbConnection`，共用私有方法需要把其中一个做成另一个的字段 ——
   * 那会让「套餐不依赖租户」这条边消失。这里只复制 8 行查询，不复制判据。
   */
  private async dictionaryLabels(
    dictType: string,
    fallback: ReadonlyMap<string, string>,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await readRows<{ value: unknown; label: unknown }>({
      manager: this.db.manager(),
      entity: DICT_DATA_ENTITY,
      alias: DICT_ALIAS,
      columns: [
        { select: `${DICT_ALIAS}.value`, as: 'value' },
        { select: `${DICT_ALIAS}.label`, as: 'label' },
      ],
      where: (qb) => qb
        .where(`${DICT_ALIAS}.dictType = :dictType`, { dictType })
        .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 }),
    })
    return new Map([...fallback, ...rows.map((row) => [String(row.value), String(row.label)] as const)])
  }

  private async packageViewsOf(rows: readonly PackageRow[]): Promise<readonly TenantPackageView[]> {
    if (rows.length === 0) {
      return []
    }
    const statusLabels = await this.dictionaryLabels(COMMON_STATUS_DICT, COMMON_STATUS_STATIC_LABELS)
    return rows.map((row) => packageViewOf(row, statusLabels))
  }
}

/**
 * `MODEL:tenantPackage.queryFields`，顺序逐字照抄契约：`name`、`remark`、`status`。
 *
 * `remark` 在这里是 **`EQ`**（不是 `like`）：契约写的就是 `EQ`，契约快照里那条
 * `{"propertyName":"remark","operator":"EQ","type":"string"}`。实测
 * `page?remark=小功` → 0 行、`page?remark=小功能` → 1 行。**不要**因为
 * `list-by-condition` 上是 `ilike` 就把这里也改成 `like`。
 */
const PACKAGE_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'name', column: 'tp.name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', column: 'tp.remark', kind: 'text', errorName: 'remark' },
  { parameter: 'status', column: 'tp.status', kind: 'int', errorName: 'status' },
]

/** `POST list-by-condition` 的判据表；`menuIds` 是有序等值（见 {@link EntityScalar}）。 */
const PACKAGE_ENTITY_SPEC: EntityConditionSpec = {
  scalars: {
    id: { column: 'tp.id', kind: 'long' },
    createTime: { column: 'tp.createTime', kind: 'datetime' },
    updateTime: { column: 'tp.updateTime', kind: 'datetime' },
    name: { column: 'tp.name', kind: 'text' },
    remark: { column: 'tp.remark', kind: 'text' },
    status: { column: 'tp.status', kind: 'int' },
    menuIds: { column: 'tp.menuIds', kind: 'jsonArray', element: 'long' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
  },
}
