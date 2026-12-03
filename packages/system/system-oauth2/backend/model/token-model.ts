/**
 * OAuth2 **访问令牌**的模型层：对外可见的行形状。
 *
 * 只有「数据长什么样」，没有一句业务判断、没有一次库访问 —— 与 `system-post` 的
 * `post-model.ts` 同职责、同位置。
 *
 * ## 键序是协议的一部分
 *
 * 本包服务的 `/system/oauth2-token/page` 是**手写控制器**
 * （`OAuth2TokenController`，不是 `CrudController<OAuth2AccessToken>`），它回的
 * DTO 的键序是 Kotlin 里那个 `data class` 的声明序。前端把它当普通对象读，
 * 但本仓的对拍按**字节**比（`scripts/probes/runtime-crud/rtpage.py` 那一族），
 * 所以键序写进 `TOKEN_KEY_ORDER` 并有用例钉住。
 *
 * ## 十四个列里只有十一个会出现在响应里
 *
 * `system_oauth2_access_token` 有 14 列。JVM 的 DTO 只声明了 11 个
 * （`updater` / `creator` 两个审计人不出现，实测有值时也不出现 —— 见下）。
 *
 * ## `null` 值**整个键不出现**
 *
 * Jimmer 的 `NON_NULL` 序列化：`update_time` 是 `NULL` 的那一行响应里**没有**
 * `updateTime` 这个键（实测 `id=9000000001201`）。这与「键在、值是 `null`」
 * 是两种形状，前端 `'updateTime' in row` 会为此给出不同答案。
 */

/**
 * 提交给读端点的一组条件：参数名 → 原始字符串值。
 *
 * 全是字符串：解析（trim / 逗号切分）在服务层做一次，本层只当搬运工。
 */
export type TokenConditions = Readonly<Record<string, readonly string[]>>

/**
 * 一行令牌（`/system/oauth2-token/page` 的 `list` 元素）。
 *
 * 可选键（`updateTime` / `scopes` / `userInfo`）是「库里是 NULL 就缺键」那三个。
 * 其余九键**恒在**：那九列都是 `NOT NULL`（实测 `information_schema`，见
 * `tests/token-read.test.ts` 的 DDL 断言）。
 */
export interface TokenView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly accessToken: string
  readonly clientId: string
  readonly expiresTime: string
  readonly refreshToken: string
  readonly tenantId?: string
  readonly userId: string
  readonly userType: number
  readonly scopes?: readonly string[]
  readonly userInfo?: Record<string, string>
}

/**
 * 响应里键的**顺序**，逐字照抄 Kotlin `data class` 的声明序。
 *
 * 实测（`:48099`，`?pageNo=1&pageSize=50`）：`id, createTime, updateTime(有值时才在),
 * accessToken, clientId, expiresTime, refreshToken, tenantId(有值时才在), userId,
 * userType, scopes(有值时才在), userInfo(有值时才在)`。
 *
 * 注意 `updateTime` 在 `createTime` **之后**、`accessToken` **之前**：
 * 这不是「审计列排在最后」那种排版，而是实体里字段的书写顺序。
 */
export const TOKEN_KEY_ORDER: readonly (keyof TokenView)[] = [
  'id',
  'createTime',
  'updateTime',
  'accessToken',
  'clientId',
  'expiresTime',
  'refreshToken',
  'tenantId',
  'userId',
  'userType',
  'scopes',
  'userInfo',
]

/** 一页的响应形状（`{list, total}`，`total` 是十进制**字符串**）。 */
export interface TokenPage {
  readonly list: readonly TokenView[]
  readonly total: string
}
