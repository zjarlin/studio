import { platformError } from '@zjarlin/platform-http-contract/shared'

/**
 * 读请求体，要求是 JSON 对象。
 *
 * 放在 `backend/` 而不是各功能包里：只要有第二份实现，`JSON 格式非法` 与
 * `请求必须是 JSON 对象` 这两条文案就会分叉，而前端是按文案分支的
 * （`account.ts` 会把「请求必须是 JSON 对象」当参数错误直接抛给用户）。
 */
export async function jsonObjectBody(request: Request): Promise<Record<string, unknown>> {
  let value: unknown
  try {
    value = await request.json()
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  return value as Record<string, unknown>
}

/** `URLSearchParams` → 普通对象。重复键取最后一个，与 `Map` 语义一致。 */
export function recordOf(query: URLSearchParams): Readonly<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const [key, value] of query) {
    result[key] = value
  }
  return result
}

/** 资源编码来自 URL 路径；非法百分号编码属于客户端参数错误，不是服务端 500。 */
export function decodeResourceCode(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    throw platformError('validation', '资源编码非法')
  }
}
