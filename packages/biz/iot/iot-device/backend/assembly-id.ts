/**
 * 装配工作台的 `?id=` 判据 —— **放在 backend 根层**，因为它被 controller 与
 * service 两侧都要用（数字转换必须发生在 service 里，见下面的顺序表）。
 *
 * ## 一、`?id=` 为什么不能复用 `legacyIdentifier`
 *
 * `/iot/device/get`、`/iot/product/get` 那一族的 `id` 是 Ktor 的委托属性
 * （`val id: Long by call.queryParameters`），一次判完；失败由 `PlatformWeb.kt`
 * 翻成 `请求参数 id 不能为空` / `请求参数 id 格式错误`。装配工作台**不是**那条路径：
 * `assemblyOwner()` 只把 `queryParameters["id"]` 当 `String` 传下去，`toLongOrNull()`
 * 在 `AssemblyDatabase.owner()` 里。
 *
 * ## 二、判定顺序：Ktor 委托在请求体之前，数值判据在之后
 *
 * | 判据 | 谁判 | 相对 `call.receive<T>()` |
 * | --- | --- | --- |
 * | 键缺失 | Ktor 委托（`MissingRequestParameterException`）| **之前** |
 * | 键重复 | Ktor 委托（`ParameterConversionException`）| **之前** |
 * | 不是合法 `Long` | service 的 `toLongOrNull()` | **之后** |
 * | 资产无未删行 | `owner()` | 之后 |
 * | 图节点缺席/归档/租户不可见 | `owner()` | 之后 |
 *
 * 真库逐条实测（`:48099`）：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | 不带 `id` | `请求参数 id 不能为空` |
 * | `?id=` / `abc` / `1.0` / `%201` / `--1` / `1_0` / 越 int64 | `产品或设备标识不合法`（有合法体时）|
 * | 同上但请求体缺失/坏 | `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `?id=1&id=2` | `请求参数 id 格式错误`（**先于**请求体）|
 * | `?id=%2B1` / `-0` / `0` / int64 上界 | 解析成功 → 走「不存在」 |
 * | 数字但资产表无未删行 | `产品或设备不存在` |
 * | 资产在、图节点缺席/归档/租户不可见 | `资产尚未建立图身份或无权访问` |
 *
 * 合成一条的代价是「原因消失」：前端据此区分「选错了设备」与「这个设备的图还没建」，
 * 两种处置完全不同；而把数值判据提到请求体之前，会让「客户端发了个坏请求体」
 * 报成「你的 id 不对」——前者是开发期的错，后者是用户点错了。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { javaLongOrNullOf } from '@zjarlin/scalar-kit'

// ----------------------------------------------------------------------- ?id=

/**
 * 装配端点的 `?id=`：只做 Ktor 的 **String 委托**那两档，**不转数字**。
 *
 * ## 为什么「转数字」不能留在这里
 *
 * Kotlin 侧这一行是：
 *
 * ```kotlin
 * // IotAssemblyController.kt
 * private fun RoutingCall.assemblyOwner(kind: AssemblyKind) =
 *     AssemblyOwner(kind, queryParameters["id"]!!)      // ← 这里是 String
 *
 * // AssemblyDatabase.kt —— owner()，在 service 里
 * val assetId = owner.id.toLongOrNull() ?: throw ValidationException("产品或设备标识不合法")
 * ```
 *
 * 也就是说 `?id=` 的判定被**拆成两段**、隔在请求体两侧：
 *
 * | 判据 | 位置 | 发生在 `call.receive<T>()` 之前还是之后 |
 * | --- | --- | --- |
 * | 键缺失 | Ktor 委托 | **之前** |
 * | 键重复（Ktor 的 `ParameterConversionException`）| Ktor 委托 | **之前** |
 * | 不是合法 `Long` | service 的 `toLongOrNull()` | **之后** |
 *
 * 修前这里一次判完五档（含「不是合法 Long」），于是 `PUT ?id=abc` 配空体回的是
 * `产品或设备标识不合法`，而 JVM 回 `请求体缺失、格式错误或 Content-Type 不受支持`。
 * 真库实测三条（`:48099`）：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | `PUT /assembly`（无 `id`、无体）| `请求参数 id 不能为空` |
 * | `PUT /assembly?id=1&id=2`（无体）| `请求参数 id 格式错误` |
 * | `PUT /assembly?id=abc`（无体）| `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `PUT /assembly?id=abc`（合法体）| `产品或设备标识不合法` |
 *
 * 所以本函数只回答「Ktor 委托那两档」，数值判据属于 {@link assemblyOwnerAssetId}
 * 那一层 —— 它在 service 里被调用，自然落在 `receive` 之后。
 *
 * ## 空串在这里是**合法**的
 *
 * `?id=`（空串）在 JVM 上过了 Ktor 委托（String 不缺、不重），失败在后面的
 * `toLongOrNull()`。所以这里返回 `""`，让下游给出 `产品或设备标识不合法` ——
 * 与「完全不带 `id`」分成两句，因为前者是前端拼错了 URL，后者是没选设备。
 */
export function assemblyOwnerTextOf(query: URLSearchParams): string {
  const values = query.getAll('id')
  // Ktor 在重复键上抛 `ParameterConversionException`，`PlatformWeb.kt` 翻成
  // `请求参数 id 格式错误`。与 CRUD 条件参数那条「取第一个且不报错」的宽容口径
  // **不是**一回事（见 `legacySingleParameter` / `legacyFirstParameter` 的分工）。
  if (values.length > 1) {
    throw platformError('validation', '请求参数 id 格式错误')
  }
  const raw = values[0]
  // 完全不带这个键 → Ktor 的 `MissingRequestParameterException`。
  if (raw === undefined) {
    throw platformError('validation', '请求参数 id 不能为空')
  }
  return raw
}

/** 便携入口：从 `Request` 上取（`new URL(request.url).searchParams`）。 */
export function assemblyOwnerText(request: Request): string {
  return assemblyOwnerTextOf(new URL(request.url).searchParams)
}

/**
 * 把 {@link assemblyOwnerText} 拿到的原文转成**十进制字符串**：
 * `AssemblyDatabase.owner()` 里那句 `owner.id.toLongOrNull()`。
 *
 * 19 位主键过 `Number()` 会丢精度（`2126533990740086784` → `2126533990740086800`），
 * 而它随后要变成 `iot_node.source_id` 的判据值，所以全程走字符串。
 *
 * **必须在 service 层调用**，不能在路由入口 —— 见 {@link assemblyOwnerTextOf}
 * 的顺序表：JVM 对 `?id=abc` 是先把请求体读完才轮到这一句。
 */
export function assemblyOwnerAssetId(text: string): string {
  const parsed = javaLongOrNullOf(text)
  if (parsed === null) {
    throw platformError('validation', '产品或设备标识不合法')
  }
  return parsed
}
