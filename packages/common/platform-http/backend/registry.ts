import type { AnyRouter } from "@trpc/server"

import { isProcedureName, procedureNameStartsWith, procedureSegments } from "../shared/index.ts"

/**
 * 一条已登记的 router。`token` 是退订凭证：卸载时**只摘自己这一项**，
 * 不能按名字整体删 —— 同名栈里可能还有别人压着的条目。
 */
export interface RouteEntry {
  readonly name: string
  readonly router: AnyRouter
  readonly token: symbol
  /** 登记时快照的过程名，用于重复检测与 `inspect()`；router 本身不再变，快照不会失效。 */
  readonly procedures: readonly string[]
}

/**
 * tRPC router 注册表。
 *
 * 三条纪律，都是踩过的坑：
 *
 * 1. **同名是栈，不是「单值 + previous 快照」**。快照式回退会让后注册者的 disposer
 *    把已卸载的前一个**复活**，此后没人回收（静默泄漏，`inspect()` 也看不出来）。
 * 2. **重复过程名在登记时抛错**。tRPC 的 `mergeRouters` 只会给 `Duplicate key: x`，
 *    没有「谁和谁撞了」；等到 HTTP 侧 500 才发现，排查成本差一个数量级。
 * 3. **注册表不 merge**。合并是服务的事（要拿到 `initTRPC` 实例），注册表只存条目，
 *    这样它不依赖 tRPC 运行时，测试可直接构造。
 */
export class RouteRegistry {
  private readonly stacks = new Map<string, RouteEntry[]>()

  constructor(
    /** 同名 router 的最大注册数。超限抛错，不静默丢弃。 */
    private readonly maxRouters: number,
  ) {}

  /** 登记一个 router，返回退订函数（幂等，只摘自己）。 */
  add(name: string, router: AnyRouter): () => void {
    if (name.length === 0) throw new Error("http: router 名不能为空")
    const stack = this.stacks.get(name) ?? []
    if (stack.length >= this.maxRouters) {
      throw new Error(
        `http: router "${name}" 的注册数超过上限 ${this.maxRouters}，` +
          `请检查是否有插件忘了把退订函数交给 ctx.effect`,
      )
    }
    const procedures = procedurePathsOf(router)
    for (const procedure of procedures) {
      const owner = this.ownerOf(procedure)
      if (owner !== undefined) {
        throw new Error(
          `http: 路由 "${procedure}" 已由 "${owner}" 注册，不能再由 "${name}" 注册（同一过程名只能有一个入口）`,
        )
      }
    }
    const entry: RouteEntry = { name, router, token: Symbol(name), procedures }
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

  /** 每个名字的**生效**条目（栈顶）；同名旧条目被压住，不参与合并。 */
  effective(): RouteEntry[] {
    return [...this.stacks.values()].flatMap((stack) => {
      const top = stack[stack.length - 1]
      return top === undefined ? [] : [top]
    })
  }

  /** 生效过程名总表（合并后的样子），用于诊断与「未注册路径」的可读报错。 */
  procedureNames(): string[] {
    return this.effective()
      .flatMap((entry) => entry.procedures)
      .sort()
  }

  /**
   * 某个过程名（或它的某棵子树）由谁注册。
   *
   * 支持前缀查：`ownerOf("iot.assembly")` 在只注册了 `iot.assembly.latest` 时返回该名字，
   * 便于「404 了，但我记得注册过」的场景直接看出注册的是子路径。
   */
  ownerOf(procedureOrPrefix: string): string | undefined {
    for (const entry of this.effective()) {
      if (entry.procedures.some((item) => procedureNameStartsWith(item, procedureOrPrefix))) {
        return entry.name
      }
    }
    return undefined
  }

  /** 诊断：`{ routerName: 栈深度 }`；没有登记时是空对象。 */
  inspect(): Record<string, number> {
    return Object.fromEntries([...this.stacks].map(([name, stack]) => [name, stack.length]))
  }

  /** 卸载/重装用：清空全部条目。 */
  clear(): void {
    this.stacks.clear()
  }
}

/**
 * 取一个 router 暴露的全部过程名（`a.b.c` 形式的全路径）。
 *
 * `_def.procedures` 是 tRPC 编译器产出的扁平表，嵌套 router 已在其中展开成点号路径，
 * 所以这里不需要自己递归 —— 递归一份会和 tRPC 的展开规则慢慢分叉。
 *
 * 注册侧顺手校验段合法性：非法段（含 `/`、空白）在内存 router 里能存在，
 * 但经 URL 序列化后打不通（实测 `a b` → `%20` → 404），必须在登记时就拦下。
 */
export function procedurePathsOf(router: AnyRouter): string[] {
  const procedures = (router as unknown as { _def?: { procedures?: Record<string, unknown> } })._def?.procedures
  if (procedures === undefined || procedures === null) {
    throw new Error("http: 不是 tRPC router（缺少 _def.procedures）")
  }
  const names = Object.keys(procedures)
  for (const name of names) {
    if (!isProcedureName(name)) {
      throw new Error(
        `http: 过程名 "${name}" 含非法段（只允许字母、数字、下划线、连字符、中文，段之间用 . 分隔）；` +
          `每个段 ${procedureSegments(name).filter((segment) => segment.length === 0).length ? "不能为空" : "不能含 / 或空白"}`,
      )
    }
  }
  return names.sort()
}
