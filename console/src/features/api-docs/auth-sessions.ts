export interface ApiAuthSession {
  id: string
  name: string
  token: string
}

export function createAuthSession(name: string, token: string, id: string = crypto.randomUUID()): ApiAuthSession {
  const normalizedName = name.trim()
  const normalizedToken = token.trim()
  if (!normalizedName) throw new Error('登录态名称不能为空')
  if (!normalizedToken) throw new Error('Bearer Token 不能为空')
  return { id, name: normalizedName, token: normalizedToken }
}
