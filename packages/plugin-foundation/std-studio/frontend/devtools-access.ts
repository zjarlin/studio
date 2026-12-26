export interface DevToolsSessionLike {
  readonly role?: unknown
}

/** 生产 DevTools 能看到全部组件状态；只给管理员（包括匿名超管）。 */
export function canUseDevTools(session: DevToolsSessionLike | null | undefined): boolean {
  return session?.role === 'admin'
}
