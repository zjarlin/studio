/**
 * 租户模块的数据契约（前后端共用）。
 *
 * ## 这份形状是 182 实测出来的，不是从 Kotlin 源码推的
 *
 * 探针：`/root/tswork/probe/tenant-probe2.py`、`tenant-probe3.py`、`tenant-probe5.py`
 * 打 `wt-jvm-post:48097`（真 `application.jar` + 真 PG 库 `wt_dept_cmp`）。
 * 直接读源码会得到三个**相反的**结论，每一条都有实测反证：
 *
 * | 直觉 | 实测 |
 * |---|---|
 * | `fetchPaths` 只列了 `contactUser.{id,nickname,realname,username}`，所以 `contactUser` 就四个字段 | **22 个标量**（`SystemUser` 的 `allScalarFields()` 减 `password`） |
 * | `menuIds` 的 `arrayItemType` 是 `integer`，所以是数字数组 | **十进制字符串数组**（`["1","2",…]`，与 `id` 同一个 `Long → String` 规则） |
 * | 字典翻译查不到时写空串 | **整个键消失**（`status=9` 时行里没有 `status_dictText`） |
 *
 * 为什么会这样：`ResponseFetcherBuilder` 对 `fetchPaths` 的每一段调
 * `buildFetcher(targetType, nestedPaths, nestedExcludes)`，而它内部起手就是
 * `FetcherImpl(...).allScalarFields()` —— 嵌套 fetch **不是**按路径裁剪，
 * 而是「目标实体的全标量 + 路径上追加的关联」。只有 `excludePaths` 能减东西，
 * 所以 `contactUser` 少的是 `password`，不是「除了四个之外的一切」。
 */

/**
 * 租户切换器的数据契约。
 *
 * 顶栏选择器只消费 `id` / `name` 两个字段，但它是「租户」这个业务对象的视图，
 * 归 `shared` 而不是留在页面里：宿主做多租户代访问时需要同一份形状。
 */
export interface TenantOption {
  id: string
  name: string
}


/**
 * `system_tenant` 一行的**响应形状**。
 *
 * 键序逐字照抄 182 报文（`JSON.stringify` 保序，前端按字节对拍时这就是契约）：
 *
 * ```
 * id, createTime, updateTime, accountCount, contactMobile, contactName, expireTime,
 * name, status, websites, contactUser, tenantPackage, contactUserId, tenantPackageId,
 * status_dictText
 * ```
 *
 * 这条顺序的规律是「`BaseEntity` 的 `id/createTime/updateTime` → 其余标量按属性名字母序 →
 * 关联按属性名字母序 → `<关联>Id` id 视图 → 字典翻译」，三段各有实测：
 * `accountCount` 在 `contactMobile` 前（字母序）、`contactUser` 在 `tenantPackage` 前、
 * `contactUserId` 在 `tenantPackageId` 前（关联名字母序）、`status_dictText` 恒最后。
 *
 * ## 哪些键会消失
 *
 * 1. **可空标量为 `NULL` 时键整个不出现**（Jimmer `NON_NULL` 序列化）。
 *    实测 `id=2002`（`accountCount` / `contactMobile` / `expireTime` / `websites` 全是
 *    `NULL`）的行只有 8 个键。`websites` 是 `[]` 时键**在**、值是空数组。
 * 2. **`status_dictText` 在字典里查不到这个取值时也不出现**：把
 *    `system_tenant.status` 改成 `9`（`common_status` 里没有这个值）之后，
 *    `get?id=2002` 的报文里没有 `status_dictText` 这个键 —— 不是空串。
 *    这与 `/system/post` 那边「查不到写空串」的结论**相反**，不要照抄。
 * 3. **`contactUserId` / `tenantPackageId` 恒在、值可为 `null`**：它们是
 *    `AssociationIdPropertyWriter` 的出口（`associated?.id`），只要关联被 fetch 过就写。
 *    外键指向一行**不存在**的记录时也是 `null`（实测把 `contact_user_id` 改成 `999999`：
 *    `contactUser` 键消失、`contactUserId` 变 `null`），所以它取的是**关联对象的 id**
 *    而不是原始外键列。
 *
 * `updater` / `creator` 是关联（`BaseAudit`），`fetchPaths` 里没有、
 * `allScalarFields()` 不覆盖关联 —— 实测响应里确实没有这两个键。
 */
export interface TenantView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly accountCount?: number
  readonly contactMobile?: string
  readonly contactName?: string
  readonly expireTime?: string
  readonly name: string
  readonly status: number
  readonly websites?: readonly string[]
  readonly contactUser?: TenantContactUser
  readonly tenantPackage?: TenantPackageView
  readonly contactUserId: string | null
  readonly tenantPackageId: string | null
  readonly status_dictText?: string
}

/**
 * `contactUser`：`SystemUser` 的**全标量**减 `password`（`excludePaths` 唯一命中的一条）。
 *
 * 键序实测：`id, createTime, updateTime, avatar, detailAddress, email, entryDate,
 * idCard, loginDate, loginIp, mobile, nation, nativePlace, nickname, realname,
 * remark, sex, status, tenantId, userType, username, workNo, sex_dictText, status_dictText`。
 *
 * 两个字典键分别来自 `@Dict("system_user_sex")` 与 `@Dict("common_status")`，
 * 都遵循「查不到就不出现」。`currentArea` **不在**这里：它是关联，
 * `allScalarFields()` 不覆盖；库里的 `current_area_id` 也没有对应的标量属性
 * （Kotlin 侧只有 `@ManyToOne val currentArea: Area?`）。
 */
export interface TenantContactUser {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  readonly entryDate?: string
  readonly idCard?: string
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  readonly sex?: string
  readonly status: number
  readonly tenantId?: string
  readonly userType: number
  readonly username: string
  readonly workNo?: string
  readonly sex_dictText?: string
  readonly status_dictText?: string
}

/**
 * `tenantPackage`：`fetchPaths` 是 `tenantPackage.*`，即目标实体的全标量。
 *
 * 键序实测 `id, createTime, updateTime, name, remark, status, menuIds, status_dictText`
 * —— `menuIds` **排在 `status` 之后**，不是字母序的位置。这一处与角色的
 * `dataScopeDeptIds`（`Set<Long>`，排在 `remark` 与 `sort` 之间、也就是字母序位置）
 * 不同；两处都是真 JVM 报文，照抄各自的位置，不要「统一一下」。
 *
 * `menuIds` 是**十进制字符串数组**：库里 `menu_ids` 是 `jsonb` 数字数组，
 * 但 Jimmer 的 `@Serialized List<Long>` 走平台 `Long → String` 序列化器。
 * 实测 `["1","2","5",…]`，前端 `TenantPackageVO.menuIds: number[]` 直接
 * `Number()` 就能用（19 位以内安全），**不要**为了「类型对齐」把它改成数字数组。
 */
export interface TenantPackageView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly name: string
  readonly remark?: string
  readonly status: number
  readonly menuIds?: readonly string[]
  readonly status_dictText?: string
}

/** `page` 的一页；`total` 沿用平台口径（十进制字符串）。 */
export interface TenantPage {
  readonly list: readonly TenantView[]
  readonly total: string
}

/** 套餐 `page` 的一页。与 {@link TenantPage} 同形，只是 `list` 的元素类型不同。 */
export interface TenantPackagePage {
  readonly list: readonly TenantPackageView[]
  readonly total: string
}

/**
 * `GET /system/tenant/get-by-website` 的响应（`TenantSiteSummary`）。
 *
 * 这条端点 `allowAnonymous`，是登录页按域名找租户用的。只有两个字段：
 * Kotlin `select(table.id, table.name)`。
 */
export interface TenantSiteSummary {
  readonly id: string
  readonly name: string
}

export * from './tenant.ts'
export * from './tenant-package.ts'
