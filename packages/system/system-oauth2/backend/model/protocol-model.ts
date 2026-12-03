/**
 * OAuth2 **协议端点**（`/system/oauth2/**`）的模型层：请求/响应形状。
 *
 * 与 `token-model.ts` 是两族：那一族是「管理端读令牌表」，这一族是
 * **第三方客户端**走的 OAuth2 协议（`/token` 换令牌、`/check-token` 校验、
 * `/user/*` 按 scope 取用户）。两者共用同一批表，但端点的判据完全不同 ——
 * 管理端那三条是「分页/删除」，这五条是「凭据换令牌」。
 *
 * ## 类型不是内部选择，是 OAuth2 规范 + 本仓实测
 *
 * 响应字段名一律**下划线**（`access_token` / `token_type` / `expires_in`）：
 * 那是 RFC 6749 §5.1 规定的线格式，不是本仓的风格选择。同一份响应里
 * `expires_in` 是**字符串** `"1799"` 而不是数字（`:`48099` 实测），
 * 因为 JVM 的 DTO 把它声明成了 `String`，而前端与第三方客户端都按
 * 「拿来做 `Number()`」用，两种形状都能用 —— 但本仓对拍按字节比，
 * 所以类型必须照抄。
 */

/**
 * 一次令牌签发的结果（`POST /system/oauth2/token` 的 `data`）。
 *
 * 五个键**恒在**，其中 `scope` 可以是 `null`（实测：不带 `scope` 参数时回
 * `"scope": null`，**不是**缺键）。这一条与 `token-model.ts` 里
 * 「`null` 值整个键不出现」的口径**相反** —— 两族走的是不同的序列化路径
 * （那族是 Jimmer 的 `NON_NULL`，这族是手写 DTO 里显式写了 `String?`）。
 */
export interface OAuth2TokenResponse {
  readonly access_token: string
  readonly refresh_token: string
  readonly token_type: string
  readonly expires_in: string
  readonly scope: string | null
}

/**
 * `POST /system/oauth2/token` 的五种 `grant_type`。
 *
 * `implicit` 在 RFC 6749 里**不走 `/token`**（它直接从 `/authorize` 回
 * `access_token`），而 JVM 把它当成一个会在 `/token` 上被拒的 grant：
 * `400 不支持该授权类型`。两种文案要分开 —— `1002020003`
 * 是「客户端的 `authorized_grant_types` 里没有这个 grant」，
 * `400 不支持该授权类型` 是「这个 grant 根本不在 `/token` 上实现」。
 */
export const TOKEN_GRANT_TYPES = [
  'authorization_code',
  'password',
  'client_credentials',
  'refresh_token',
  'implicit',
] as const

export type TokenGrantType = (typeof TOKEN_GRANT_TYPES)[number]

/**
 * `system_oauth2_client` 的一行（只要协议端点用得上的那些列）。
 *
 * `authorizedGrantTypes` / `scopes` 是 `jsonb` 列，库里可能是 `null`
 * （实测 `c` / `cid1` / `m2cf27a` 三行的两列都是 `null`），
 * 也可能是**没建表约束的任意 JSON**（实测 `["g"]` 这种）。
 */
export interface OAuth2ClientRow {
  readonly clientId: string
  readonly name: string
  readonly status: number
  readonly secret: string | null
  readonly accessTokenValiditySeconds: number
  readonly refreshTokenValiditySeconds: number
  readonly authorizedGrantTypes: readonly string[] | null
  readonly scopes: readonly string[] | null
  readonly autoApproveScopes: readonly string[] | null
  readonly redirectUris: readonly string[] | null
}

/**
 * `POST /system/oauth2/check-token` 的响应（`data` 部分）。
 *
 * ## 它是**另一个形状**，不是「访问令牌行」的驼峰版
 *
 * 实测（`:48098`，四枚令牌逐格摆出 null / 空数组 / 重复项 / 大数值）：
 *
 * ```json
 * {"user_id":"1","user_type":2,"tenant_id":"2002","client_id":"default",
 *  "scopes":["user.read","user.write"],"access_token":"zzqlive","exp":"1796314006"}
 * ```
 *
 * 七条差别，每一条都单独测过：
 *
 * | 维度 | 这里 | `system_oauth2_access_token` 行 |
 * | --- | --- | --- |
 * | 键名 | **下划线** | 驼峰 |
 * | `user_id` | **字符串** `"1"` / `"0"` | 数字 |
 * | `tenant_id` | 字符串或 **`null`（键在）** | 数字或 null |
 * | `scopes` | `null` 列 → **`[]`** | `null` |
 * | `exp` | **秒级 epoch 的十进制字符串** | `expires_time` 原始时间戳 |
 * | `refresh_token` / `user_info` | **不在** | 在 |
 * | 键序 | `user_id → user_type → tenant_id → client_id → scopes → access_token → exp` | — |
 *
 * 上一版直接回访问令牌行（驼峰、七个键全不同），于是「拿 access_token 换一份
 * 元信息」的第三方客户端在本仓上一条字段都读不到 —— 而 HTTP 是 200，
 * 看起来像「服务正常但数据不对」。
 *
 * ## `exp` 是按 **UTC** 解释 `expires_time` 墙上时间得到的
 *
 * 实测：`expires_time='2030-05-06 07:08:09.999500'` → `exp="1904281689"`，
 * 即 `2030-05-06T07:08:09Z` 的**整秒**（`.999500` 被截掉，不是四舍五入）。
 * 本仓 `grm-db` 的 PG 会话时区恒为 UTC，所以这与列的书写口径一致。
 */
export interface OAuth2CheckTokenResponse {
  readonly user_id: string
  readonly user_type: number
  readonly tenant_id: string | null
  readonly client_id: string
  /** `scopes` 列是 `null` 时是**空数组**（不是 `null`、不是缺键）。 */
  readonly scopes: readonly string[]
  readonly access_token: string
  /** 秒级 epoch，**字符串**。小数秒截断（`floor`）。 */
  readonly exp: string
}

/**
 * 一条刷新令牌（`system_oauth2_refresh_token` 的一行）。
 *
 * 与 {@link OAuth2AccessTokenRow} 分开：这张表**没有** `user_info` 与
 * `access_token`，而刷新时要读的是它（实测：只存在于本表的刷新令牌能刷新成功）。
 */
export interface OAuth2RefreshTokenRow {
  readonly refreshToken: string
  readonly clientId: string
  readonly userId: number
  readonly userType: number
  readonly tenantId: number | null
  readonly scopes: readonly string[] | null
  readonly expiresTime: string
}

/**
 * 一条访问令牌（`system_oauth2_access_token` 的一行，只要校验链用得上的列）。
 *
 * `userId === 0` 表示**没有用户**（`client_credentials` 签发的那种）——
 * 实测：`client_credentials` 签出的行是 `user_id=0, user_type=2, tenant_id=NULL`，
 * 而 `password` 签出的是 `user_id=1, user_type=2, tenant_id=2002`。
 * 这不是「用户 0」，是「不属于任何用户」，所以 /user/* 拿到它会回
 * `1002003003 用户不存在`。
 */
export interface OAuth2AccessTokenRow {
  readonly accessToken: string
  readonly refreshToken: string
  readonly clientId: string
  readonly userId: number
  readonly userType: number
  readonly tenantId: number | null
  readonly scopes: readonly string[] | null
  readonly expiresTime: string
  readonly userInfo: Readonly<Record<string, string>> | null
}

/**
 * `GET /system/oauth2/user/get` 的响应（`data` 部分）。
 *
 * ## 这份声明是**线格式**，不是内部形状
 *
 * 字段顺序 = JSON 键序（见 `protocol-service.ts` 的 `userInfoOfId()` 里的
 * 28 键表）：`id` → 两个时间戳 → 其余**按字母序** → 关系四件 → 两个字典文本。
 *
 * ## 除 `id` / 关系四件外，**每个键都可能不出现**
 *
 * JVM 这一侧是 NON_NULL 序列化：某一列为 NULL（或字典里查不到标签）时
 * **整个键不出现**，而不是给 `null` / `""`。十三条探针实测（`:48098`）：
 *
 * | 探针 | 键数 |
 * | --- | --- |
 * | 只有 `NOT NULL` 列 | 11 |
 * | `+ nickname` / `+ remark=''` | 12 |
 * | `sex='1'`（字典里查得到） | 13 |
 * | `sex='男'`（字典里查不到） | 12（有 `sex` 无 `sex_dictText`） |
 * | `status=9`（字典里查不到） | 10（连 `status_dictText` 都没有） |
 * | 全字段 | 28 |
 *
 * 所以这里除了 `id` 与四个关系字段，其余一律可选 —— 写成必填会让调用方以为
 * 「`nickname` 恒在」，而前端按 `data.nickname` 直接渲染就会显示 `undefined`。
 *
 * ## 与 `/token` 响应的 `scope: null` 相反
 *
 * 那一条是**键在、值为 null**（手写 DTO 里显式写了 `String?`），这一条是
 * **键不在**（NON_NULL）。两处都是实测，不要按一个统一。
 */
export interface OAuth2UserInfo {
  readonly id: string
  /** 秒级文本（库里是微秒）。列是 `NOT NULL`，正常情况下恒在。 */
  readonly createTime?: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  /** `date` 列 → `2026-03-04`（不补 `00:00:00`）。 */
  readonly entryDate?: string
  readonly idCard?: string
  /** `timestamp` 列 → 秒级文本。 */
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  /** 库里**原文**（`"男"` 也照原样），不做 `0/1/2` 归一。 */
  readonly sex?: string
  readonly status?: number
  readonly tenantId?: string
  readonly userType?: number
  readonly username?: string
  readonly workNo?: string
  /** 完整对象数组（**不是**名字数组），元素见 {@link OAuth2DeptInfo}。 */
  readonly depts: readonly OAuth2DeptInfo[]
  readonly posts: readonly OAuth2PostInfo[]
  /** 编号字符串数组，顺序按**边表**（不是编号序）。 */
  readonly deptIds: readonly string[]
  readonly postIds: readonly string[]
  /** `system_user_sex` 的标签；库里查不到这个值时**整个键不出现**。 */
  readonly sex_dictText?: string
  /** `common_status` 的标签；同上。 */
  readonly status_dictText?: string
}

/**
 * `/user/get` 里 `depts[]` 的一个元素（十一键的上限，逐字实测）。
 *
 * `updateTime` / `email` / `name` / `phone` / `sort` / `tenantId` 为 NULL 时
 * 缺键，剩下的五键是：`id` / `createTime` / `leafFlag` / `status` / `status_dictText`。
 * `leafFlag` 是 `NOT NULL` 的 `boolean`，原样透出（不转 `0/1`）。
 */
export interface OAuth2DeptInfo {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status?: number
  readonly tenantId?: string
  readonly status_dictText?: string
}

/**
 * `/user/get` 里 `posts[]` 的一个元素。
 *
 * 与 {@link OAuth2DeptInfo} 的差别是列本身不同：`system_post` 没有 `tenant_id`
 * 与 `leaf_flag`，有 `code` / `remark`。九键的上限：
 * `id, createTime, updateTime, code, name, remark, sort, status, status_dictText`。
 */
export interface OAuth2PostInfo {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly code?: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  readonly status?: number
  readonly status_dictText?: string
}
