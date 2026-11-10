/**
 * 解析 JSON 字符串；不是 JSON 时原样返回（与宿主旧实现一致，避免表单配置缺省时抛错）。
 */
export function jsonParse<T = unknown>(value: string): T | string {
  try {
    return JSON.parse(value) as T
  } catch {
    console.warn(`str[${value}] 不是一个 JSON 字符串`)
    return value
  }
}
