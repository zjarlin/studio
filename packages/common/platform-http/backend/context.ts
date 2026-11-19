import { ANONYMOUS_CONTEXT, type CallContext } from "../shared/index.ts"

/**
 * 三个上下文明星的**实现**在 `shared/`，这里只转出。
 *
 * 放在 shared 的理由是它们不依赖 Cordis/tRPC：契约测试、服务端内部调用、
 * 甚至前端预览都要造主体。留在 backend 会逼 `tests/` 去 import 带
 * `@deepseek-ai/cordis` 的入口，于是「只读一个纯函数」变成「把服务端运行时
 * 拖进依赖图」。backend 保留同名转出只是为了让已有 import 路径不失效。
 */
export { ANONYMOUS_CONTEXT, callContext, principal } from "../shared/index.ts"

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
