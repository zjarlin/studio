/**
 * Kotlin `val x: String? by call.queryParameters` 的等价物。
 *
 * ## 为什么不能写成 `query.get(name)`
 *
 * Ktor 的委托属性对三个形状给出三种结果，`URLSearchParams.get()` 只表达其中的
 * 「有值」与「没这个键」两种：
 *
 * | 请求 | Kotlin（Ktor 委托） | `query.get()` |
 * | --- | --- | --- |
 * | 不带该参数 | `null` | `null`（同） |
 * | `?k=v` | `"v"` | `"v"`（同） |
 * | `?k=`（空串） | `""` | `""`（同） |
 * | `?k=a&k=b` | **`ParameterConversionException`** → 400 `请求参数 k 格式错误` | `"a"`（静默取第一个） |
 *
 * 重复键这一档是**用户可见的状态码差异**：冻结 JVM（`:48099`）上
 * `/iot/component?limit=1&limit=2`、`/iot/device/assembly/models?…&keyword=a&keyword=b`
 * 都回 400，而按 `query.get()` 实现会安静地只用第一个值算出 200。
 *
 * 与 `legacySingleParameter`（`@zjarlin/system-api`）判据相同；这里保留一个同形实现，
 * 是因为 IoT 这一族还多一条 `Int?` / `Long?` 的转换与「空串不是缺失」的区别，
 * 见 {@link ktorIntOrNull}。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { javaIntOrNullOf, javaLongOrNullOf } from '@zjarlin/scalar-kit'

/** 读一个 `String?` 查询参数；键重复是 400，不是「取第一个」。 */
export function ktorTextOrNull(query: URLSearchParams, name: string): string | null {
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
 * 读一个 `Int?` 查询参数。
 *
 * 与 {@link ktorTextOrNull} 的差别只有「有值那支」：Ktor 会把文本转成 `Int`，
 * 失败抛 `ParameterConversionException` → 400 `请求参数 <name> 格式错误`。
 * 空串**不是**缺失（`?limit=` 实测 400），只有完全不带这个键才是 `null`。
 *
 * 转换走 `javaIntOrNullOf()`（`Integer.parseInt` 的等价物，认 Unicode 数字、
 * 卡 int32 边界），不用 `Number()` + `Math.trunc()`：后者会把 `1.5` 截成 1、
 * 把 `1e3` 收成 1000、把 `abc` 静默当成「没传」，三种在 JVM 上都是 400。
 */
export function ktorIntOrNull(query: URLSearchParams, name: string): number | null {
  const text = ktorTextOrNull(query, name)
  if (text === null) {
    return null
  }
  const parsed = javaIntOrNullOf(text)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return parsed
}

/**
 * 读一个 `Long?` 查询参数，返回**十进制字符串**。
 *
 * 返回字符串而不是 `number`：本域要接 `Long` 参数的就是编号一类（19 位雪花号
 * 超过 2^53），转成 `number` 就再也指不回同一行。判据同 {@link ktorIntOrNull}，
 * 边界换成 int64。
 */
export function ktorLongTextOrNull(query: URLSearchParams, name: string): string | null {
  const text = ktorTextOrNull(query, name)
  if (text === null) {
    return null
  }
  const parsed = javaLongOrNullOf(text)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return parsed
}
