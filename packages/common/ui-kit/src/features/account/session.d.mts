export function safeRedirect(value: unknown, fallback?: string): string
export function sameSessionIdentity(previous: object, next: object): boolean
export function sessionIsActive(
  mode: string,
  session: {
    signedOut?: boolean
    mode?: string
    accessToken?: string
  }
): boolean

/** 补齐会话租户；空值或同租户返回 null（表示不需要写入）。 */
export function sessionWithTenant<T extends object>(
  session: T,
  tenantId: string | number | null | undefined
): (T & { tenantId: string }) | null
