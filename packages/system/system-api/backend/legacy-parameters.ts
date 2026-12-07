/**
 * 旧协议（`/admin-api/**`）的入参解析。
 *
 * 这些函数原本各包各写一份（`system-foundation` 的 `parameters.ts` +
 * `route.ts` 的 `single`、`system-user` 的 `parameters.ts`），
 * 但**失败文案是用户可见的契约**：Kotlin 侧
 * `val id: Long by call.queryParameters` 由 Ktor 抛
 * `MissingRequestParameterException` / `ParameterConversionException`，
 * `PlatformWeb.kt` 把它们翻成 `请求参数 <name> 不能为空` 与
 * `请求参数 <name> 格式错误`。三处各写一遍，改文案时必然漏一处，
 * 于是同一次操作经不同端点给出不同的话。所以判据与文案集中在这里。
 *
 * 只放「与端点无关」的解析；带业务含义的（`menuIdOf` 的 2^53 上限、
 * `dictionaryTypeOf` 允许空白）留在各自包里。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { javaIntOrNullOf, javaLongOrNullOf } from '@zjarlin/scalar-kit'

/**
 * 十进制整数形态的**唯一判据**：Java `Long.parseLong`。
 *
 * 修前这里是 `/^[+-]?\d+$/`，只认 ASCII 数字。JVM 上不是这样：`Long.parseLong`
 * 逐字符走 `Character.digit(ch, 10)`，认 **Unicode 的 Nd 类**（37 段、370 个码位，
 * 每个有自己数码的书写系统一整套 0–9）。真库实测（`:48099`）：
 *
 * | 请求 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | `GET /iot/device/get?id=٩١٢…`（阿拉伯-印度数字）| 200，查到同一行 | 400 `请求参数 id 格式错误` |
 * | `GET /iot/device/assembly?id=１２…`（全角）| 断言通过 → 走「不存在」 | 400 `标识不合法` |
 * | `GET /iot/device/assembly?id=१२…`（天城文）| 同上 | 同上 |
 *
 * 复刻范围收在 `@zjarlin/scalar-kit` 的 {@link javaLongOrNullOf}（表由 JDK 21
 * 枚举生成，69417 条输入与 `Long.parseLong` 零差异），这里只保留文案与
 * 「不能为空 / 格式错误」这两档的分工，不再各自写一份正则。
 */

/**
 * 读一个「委托参数」，重复键是 400。
 *
 * Kotlin 这里是 `val name: String? by call.queryParameters` —— Ktor 对重复参数
 * 抛 `ParameterConversionException`，`PlatformWeb.kt` 翻成
 * `请求参数 <name> 格式错误`。**与 CRUD 条件参数不是同一条路径**：那边是
 * `request.queryParameters.entries().associate { … }`，重复键后覆盖前、最终取
 * `firstOrNull()`，净效果是「取第一个且不报错」。两种语义都要有人用，
 * 所以两个函数并存，不要统一。
 */
export function legacySingleParameter(
  query: URLSearchParams,
  name: string,
): string | null {
  const values = query.getAll(name)
  if (values.length === 0) {
    return null
  }
  if (values.length > 1) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return values[0] ?? null
}

/**
 * 读一个「CRUD 条件参数」，重复键取第一个且不报错。
 *
 * 真库实测 `?key=a&key=b` 按 `a` 过滤、`?visible=true&visible=false` 按 `true` 过滤。
 */
export function legacyFirstParameter(
  query: URLSearchParams,
  name: string,
): string | null {
  const values = query.getAll(name)
  return values.length === 0 ? null : values[0] ?? null
}

/**
 * 主键形态的入参（`get?id=`、`breadcrumb?nodeId=`）。
 *
 * 与 Kotlin 逐字对齐的四条（真库逐条实测）：
 * - **完全没有这个参数** → `请求参数 <name> 不能为空`；
 * - `?id=`（空串）、`abc`、`1.0`、前后带空格、超出 bigint → `请求参数 <name> 格式错误`；
 * - `%2B16`（`+16`）**合法**，`String.toLong()` 收前导正号；
 * - `9223372036854775807` 合法（回 `data: null`），`9223372036854775808` 是格式错误。
 *
 * 返回值是**十进制字符串**，不是 number：19 位主键超过 2^53，转成 number 就再也
 * 查不回同一行。也不 `trim`：Kotlin 不接受前后空格，`id=%2016%20` 实测 400。
 */
export function legacyIdentifier(
  value: string | null | undefined,
  parameter = 'id',
): string {
  if (value === null || value === undefined) {
    throw platformError('validation', `请求参数 ${parameter} 不能为空`)
  }
  // 空串**不是**「没填」：Ktor 的 `queryParameters` 对 `?id=` 给出的是 `""`，
  // `String.toLong()` 在它上面抛 `ParameterConversionException` → 格式错误。
  // 真库实测 `get?id=` 就是 400 `请求参数 id 格式错误`，而完全不带 `id` 才是
  // `请求参数 id 不能为空`。这两条被前端分成不同提示，不能合并。
  const parsed = javaLongOrNullOf(value)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed
}

/**
 * 多值主键列表（`val ids: List<Long> by call.queryParameters`）。
 *
 * Ktor 对这个委托的语义是「`getAll(name)` 的每个值各转一个 `Long`」，三条实测
 * 边界都与单值版**不同**：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | 完全不带 `ids` | 400 `请求参数 ids 不能为空` |
 * | `?ids=`（空串） | 400 `请求参数 ids 格式错误` |
 * | `?ids=abc` | 400 `请求参数 ids 格式错误` |
 * | `?ids=3,155` | 400 `请求参数 ids 格式错误`（**逗号不是分隔符**） |
 * | `?ids=3&ids=155` | 合法，两个 |
 * | `?ids=3&ids=3` | 合法，两个（由 service 的 `distinct()` 去重） |
 *
 * 逗号那条最容易踩：前端的 `deleteRoleList()` 就是
 * `params: { ids: ids.join(',') }`，于是**批量删除在 JVM 上从来没成功过**。
 * 这里照抄服务端的判定（400），不改前端 —— 改前端是另一个仓库的发布节奏，
 * 而迁移的判据是「同一请求两端同结果」。台账记了这条偏差的影响面。
 *
 * `BigInt` 校验与 {@link legacyIdentifier} 相同：按 64 位判，不经 `number`，
 * 否则 19 位主键会丢精度。
 */
export function legacyIdentifiers(
  query: URLSearchParams,
  name = 'ids',
): readonly string[] {
  const values = query.getAll(name)
  if (values.length === 0) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  return values.map((value) => legacyIdentifier(value, name))
}

/**
 * 可选的整数条件（`?status=`）。
 *
 * **空串是 400**（`?status=` 给了键却没给值），完全没有这个键才是 `null`。
 * 越界 int32 也是 400 —— Kotlin 的 `Int?` 由 Ktor 判。
 */
export function legacyOptionalInt(
  value: string | null | undefined,
  parameter: string,
): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = javaIntOrNullOf(value)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed
}

/**
 * 可选的 **64 位**整数条件（`?deptId=` / `?roleId=`）。
 *
 * 与 {@link legacyOptionalInt} 的三条差别全部有 182 实测（`p23.py`，JVM `:48095`）：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | `?deptId=101` / `?deptId=%2B101` | 按 101 过滤（`"+"+101` 收，`Long` 的前导正号） |
 * | `?deptId=`（空串） | 400 `请求参数 deptId 格式错误` |
 * | `?deptId=1.0` / `?deptId=abc` / `?deptId=%20101` | 400 同上 |
 * | `?deptId=2147483648`（越 int32、在 int64 内） | **200**（回 0 行，不过滤报错） |
 * | `?deptId=9223372036854775808`（越 int64） | 400 同上 |
 *
 * 所以判据是 int64 而不是 int32：`deptId` / `roleId` 在 Kotlin 里声明成 `Long?`，
 * 按 int32 判会把 `2147483648` 这条**合法**请求变成 400。
 *
 * 返回值是**十进制字符串**：19 位编号过 `Number` 会丢精度，而它随后要变成
 * 「部门子树根」或「角色 id」的判据值。
 */
export function legacyOptionalLong(
  value: string | null | undefined,
  parameter: string,
): string | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = javaLongOrNullOf(value)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed
}
