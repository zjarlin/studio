export function createSessionRefresher(options: {
  apiBase: string
  getRefreshToken: () => string
  onRefreshed: (accessToken: string, refreshToken?: string) => void
  /**
   * 「网络那一跳」。收窄成 `(string, RequestInit)`：刷新令牌只会发一次
   * 拼好字符串的 POST，不需要支持 `fetch` 的 `Request` / `URL` 入参。
   */
  fetcher?: (input: string, init: RequestInit) => Promise<Response>
}): () => Promise<boolean>
