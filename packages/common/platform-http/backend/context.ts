import type { CallContext, LoginPrincipal } from "../shared/index.ts"

/**
 * 调用上下文的装配点。
 *
 * 为什么要一个独立的「同名栈」而不是一个可写变量：
 * 鉴权/租户是两个插件（安全插件解析 JWT，租户插件决定 `visitTenantId`），
 * 单值写法下后装的那个会**覆盖**前一个，且卸载时无处可退 ——
 * 与 `platform-db` 的驱动注册表同一个坑，这里用同一个解。
 */
export interface ContextEntry {
  readonly name: string
  readonly factory: ContextFactory
  readonly token: symbol
}

/**
 * 从 `Request` 造出 `CallContext`。
 *
 * **不要在这里做业务查询**：它在每个请求上跑一次（batch 也只跑一次），
 * 拿 JWT 解出主体是允许的，查库拼权限表会让每个请求多一跳。
 */
export type ContextFactory = (request: Request) => CallContext | Promise<CallContext>

/** 没有装配任何鉴权插件时的上下文：匿名。 */
export const ANONYMOUS_CONTEXT: CallContext = Object.freeze({
  principal: null,
  visitTenantId: null,
  accessToken: null,
})

/**
 * 造一个登录主体。字段顺序与 Kotlin `LoginPrincipal` 一致，便于对照审查。
 *
 * `permissions` / `roles` 传数组或 Set 都行：Kotlin 侧是 `Set<String>`，
 * 后端判断只关心「有没有」，不关心顺序与重复。
 */
export function principal(input: {
  userId: number
  userType?: number
  tenantId?: number | null
  permissions?: Iterable<string>
  roles?: Iterable<string>
}): LoginPrincipal {
  return {
    userId: input.userId,
    userType: input.userType ?? 0,
    tenantId: input.tenantId ?? null,
    permissions: [...(input.permissions ?? [])],
    roles: [...(input.roles ?? [])],
  }
}

/** 造一个已登录的调用上下文（服务端内部调用、测试用）。 */
export function callContext(p: LoginPrincipal, options: { visitTenantId?: number | null; accessToken?: string | null } = {}): CallContext {
  return {
    principal: p,
    visitTenantId: options.visitTenantId ?? p.tenantId ?? null,
    accessToken: options.accessToken ?? null,
  }
}

export class ContextRegistry {
  private readonly stacks = new Map<string, ContextEntry[]>()

  constructor(private readonly maxFactories: number) {}

  /** 登记上下文工厂，返回退订函数（幂等，只摘自己）。 */
  add(name: string, factory: ContextFactory): () => void {
    if (name.length === 0) throw new Error("http: 上下文工厂名不能为空")
    const stack = this.stacks.get(name) ?? []
    if (stack.length >= this.maxFactories) {
      throw new Error(
        `http: 上下文工厂 "${name}" 的注册数超过上限 ${this.maxFactories}，` +
          `请检查是否有插件忘了把退订函数交给 ctx.effect`,
      )
    }
    const entry: ContextEntry = { name, factory, token: Symbol(name) }
    stack.push(entry)
    this.stacks.set(name, stack)

    let released = false
    return () => {
      if (released) return
      released = true
      const current = this.stacks.get(name)
      if (current === undefined) return
      const index = current.findIndex((item) => item.token === entry.token)
      if (index < 0) return
      current.splice(index, 1)
      if (current.length === 0) this.stacks.delete(name)
    }
  }

  /** 生效的工厂（每个名字的栈顶），按名字排序保证装配顺序稳定。 */
  effective(): ContextEntry[] {
    return [...this.stacks.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .flatMap(([, stack]) => {
        const top = stack[stack.length - 1]
        return top === undefined ? [] : [top]
      })
  }

  /**
   * 依次跑所有生效工厂，**后者覆盖前者**的同名字段。
   *
   * 覆盖而不是合并数组：`permissions` 由安全插件给，`visitTenantId` 由租户插件给，
   * 两者写的是不同字段。真出现两个插件写同一个字段，说明装配错了，让后者的值生效
   * 至少是确定的；静默取交集会出现「权限越装越少」这种查不出原因的故障。
   */
  async build(request: Request): Promise<CallContext> {
    let context: CallContext = ANONYMOUS_CONTEXT
    for (const entry of this.effective()) {
      const next = await entry.factory(request)
      context = { ...context, ...next }
    }
    return context
  }

  inspect(): Record<string, number> {
    return Object.fromEntries([...this.stacks].map(([name, stack]) => [name, stack.length]))
  }

  clear(): void {
    this.stacks.clear()
  }
}
