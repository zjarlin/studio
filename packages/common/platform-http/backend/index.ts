import { Context, Service } from "@deepseek-ai/cordis"
import {
  initTRPC,
  TRPCError,
  type AnyRouter,
  type inferRouterContext,
  type TRPCRouterCaller,
} from "@trpc/server"
import { fetchRequestHandler } from "@trpc/server/adapters/fetch"
import { z } from "zod"

import { ContextRegistry, ANONYMOUS_CONTEXT, type ContextFactory } from "./context.ts"
import { toTrpcError, zodMessage } from "./errors.ts"
import { RouteRegistry, procedurePathsOf, type RouteEntry } from "./registry.ts"
import { HTTP_ENDPOINT, isPlatformError, isProcedureSegment, type CallContext } from "../shared/index.ts"

export { ANONYMOUS_CONTEXT, ContextRegistry, callContext, principal } from "./context.ts"
export { RouteRegistry, procedurePathsOf } from "./registry.ts"
export { fail, httpStatusOf, isTrpcErrorCode, toTrpcError, trpcCodeOf, zodMessage } from "./errors.ts"

export const Config = z.object({
  /** tRPC 的挂载前缀；客户端的 baseUrl 尾部必须与它一致。 */
  endpoint: z.string().startsWith("/").default(HTTP_ENDPOINT),
  /** 监听地址。默认只绑回环：直接暴露到 0.0.0.0 前必须自己加反代与鉴权。 */
  hostname: z.string().default("127.0.0.1"),
  /** 同一条路由可注册的 router 数（同名栈深度）。 */
  maxRoutersPerName: z.number().int().positive().default(8),
  /** 同一条上下文工厂名可注册的实现数。 */
  maxContextFactoriesPerName: z.number().int().positive().default(8),
  /**
   * 是否在错误响应里保留 `stack`。
   *
   * 默认关闭：tRPC 默认把整段调用栈塞进 `error.data.stack`，等于把内部路径、
   * 依赖版本、行号全发给前端。调试时可临时打开。
   */
  exposeStack: z.boolean().default(false),
  /**
   * 单次请求体上限（字节）；超限直接 413，不进 tRPC。
   *
   * `content-length` 只是**声明**：chunked 传输没有这个头（实测为 `null`），
   * 只查声明等于给了一条绕过路径。所以 `handleRequest` 在声明存在时快速拒绝，
   * 不存在时按上限**边读边计数**，超了立刻断流。
   */
  maxBodyBytes: z.number().int().positive().default(1_048_576),
  /**
   * 监听前是否强制要求 `db.isReady`。
   *
   * 保留开关只为「本包自己没有数据库的独立用例」；生产装配必须是 `true`，
   * 否则「先 listen 再 ready」这条缺陷无法被发现。
   */
  requireDatabaseReady: z.boolean().default(true),
})

export type HttpConfig = z.output<typeof Config>

/** `listen()` 的返回：真实端口（`port: 0` 时由系统分配）与 URL。 */
export interface HttpAddress {
  readonly hostname: string
  readonly port: number
  readonly url: string
}

/**
 * 一个 router 记录被 tRPC 装饰后的形态：每个过程都是可直接 `await` 的函数。
 *
 * 用它而不是 `ReturnType<typeof createCallerFactory<…>>`，是因为后者要求泛型实参是
 * `RouterRecord`；`AnyRouter` 不满足（`_def.record` 上没有字符串索引签名），
 * 直接写会得到 `TS2344`。
 */
export type CallerOf<TRouter extends AnyRouter> = TRPCRouterCaller<
  TRouter["_def"]["_config"]["$types"],
  TRouter["_def"]["record"]
>

/** tRPC 的上下文类型：`CallContext` 加上宿主可扩展的字段。 */
export interface HttpRequestContext extends CallContext {
  /**
   * 本次 HTTP 请求的追踪号。
   *
   * 由 `handleRequest` 生成并回写 `x-request-id` 响应头；procedure 里可以直接读它打日志。
   * 内部异常的响应文案固定为 `请求失败（requestId: …）`，用户报障时凭这个号能对上服务端日志。
   *
   * `| undefined` 与 `CallContext` 三个字段同理由：测试与内部 caller 常把
   * `requestIdOf(...)` 的结果原样展开进来。
   */
  readonly requestId?: string | undefined
}

/**
 * 建 tRPC 实例。
 *
 * **必须只建一个**（`Http.trpc`）：不同 `initTRPC` 实例产出的 router 互相 merge
 * 会得到「过程存在但类型全丢」的结果，运行时表现为 `undefined is not a function`。
 *
 * 为什么放在函数里而不是类字段：类字段在构造函数体之前求值，`errorFormatter`
 * 里读 `this.config` 会拿到 `undefined`（已踩）。这里用闭包捕获 config，顺序无关。
 */
function createTrpc(config: HttpConfig) {
  return initTRPC.context<HttpRequestContext>().create({
    errorFormatter: (opts) => {
      const { shape, error } = opts
      const requestId = requestIdOf(opts)
      const data: Record<string, unknown> = { ...shape.data }
      // `stack` 默认会给前端：内部路径、依赖版本、行号全在里面，默认必须剥掉。
      if (!config.exposeStack) {
        delete data.stack
      }
      if (requestId !== undefined) {
        data.requestId = requestId
      }
      return { ...shape, message: errorMessageOf(error, shape.message, requestId), data }
    },
  })
}

/** `createTrpc()` 的产物类型；下面几个别名都以它为基准，避免各处各写一遍 `ReturnType`。 */
type TrpcInstance = ReturnType<typeof createTrpc>

/** `trpc.middleware(...)` 造出的中间件。 */
export type HttpGuard = ReturnType<TrpcInstance["middleware"]>

/**
 * 已预置 `guard` 的 procedure 底座。
 *
 * 类型直接取 `trpc.procedure.use(guard)` 的返回：`use()` 有多个重载，
 * 手写 `ReturnType<...>` 会挑到其中一个，`input()` 之后推断出的类型与运行时不一致。
 */
export type GuardedProcedure = ReturnType<TrpcInstance["procedure"]["use"]>

/** 把 `guard` 预置进 procedure 底座（构造期调一次，结果缓存到字段）。 */
function guardBase(trpc: TrpcInstance, guard: HttpGuard): GuardedProcedure {
  return trpc.procedure.use(guard) as GuardedProcedure
}

/**
 * 错误文案的唯一决定处。
 *
 * 优先级：语义错误自带文案 → Zod 第一条 issue → `cause.bizMessage` → 未知异常固定文案。
 *
 * **未知异常绝对不能把原始 message 发给前端**：`crawler`/`pg`/`fs` 的异常里带
 * 连接串、绝对路径、SQL 片段。Kotlin 侧对应的是「请求失败 + requestId」，这里逐字对齐。
 */
function errorMessageOf(error: TRPCError, fallback: string, requestId: string | undefined): string {
  const cause = error.cause
  if (isPlatformError(cause)) {
    return cause.message
  }
  const zod = zodMessage(error)
  if (zod !== undefined) {
    return zod
  }
  const business = businessMessageOf(error)
  if (business !== undefined) {
    return business
  }
  if (error.code === "INTERNAL_SERVER_ERROR") {
    return requestId === undefined ? "请求失败" : `请求失败（requestId: ${requestId}）`
  }
  // 其余是 tRPC 自己的诊断文案（`No procedure found on path "x"` 之类），对排查有用且不含内部数据。
  return fallback
}

/**
 * 读请求体，累计字节超过 `limit` 就放弃。
 *
 * 为什么要自己读一遍而不是只信 `content-length`：chunked 请求没有这个头（实测为 `null`），
 * 只查声明等于给了一条绕过路径 —— 声明 0 字节、实际灌 200 MB 也能进 tRPC。
 *
 * 返回 `null` 表示超限（调用方回 413）；返回 `{ body }` 时 `body` 可能是 `undefined`
 * （GET 之类没有请求体的情况），此时原样重建 Request 即可。
 */
async function readBodyCapped(
  request: Request,
  limit: number,
): Promise<{ tooLarge: true } | { tooLarge: false; body: Uint8Array | undefined }> {
  if (request.body === null) return { tooLarge: false, body: undefined }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue
      total += value.byteLength
      // 先比上限再入栈：超限后不再保留任何字节，也不继续读。
      if (total > limit) {
        try {
          await reader.cancel()
        } catch {
          // 取消失败不影响结论：已经决定拒绝，连接由运行时自己收尾。
        }
        return { tooLarge: true }
      }
      chunks.push(value)
    }
  } finally {
    // 正常读完时 reader 已结束，release 让底层流可以回收。
    reader.releaseLock?.()
  }
  if (chunks.length === 0) return { tooLarge: false, body: new Uint8Array(0) }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { tooLarge: false, body: merged }
}

/**
 * 把已读出的字节包成 `BodyInit`。
 *
 * 不是多余的转换：DOM 的 `BlobPart` / `BufferSource` 要求底层缓冲区就是
 * `ArrayBuffer`（`ArrayBufferView<ArrayBuffer>`），而本包读出来的是
 * `Uint8Array<ArrayBufferLike>` —— 它也可能是 `SharedArrayBuffer` 支撑的。
 * 宿主把 `lib` 开到 `DOM` 时这层差异是 TS2322，只开 `ESNext` 时又看不出问题，
 * 典型的「库自己 tsc 过、消费方编译失败」。
 *
 * 先复制进一个新的 `ArrayBuffer` 再交给 `Blob`，有两个直接好处：
 * 1. 类型上确定是 `ArrayBuffer`，不需要 `as`；
 * 2. `Blob` 持有独立副本，调用方之后改 `read.body` 的缓冲区不会影响已建好的请求。
 */
function bodyInitOf(body: Uint8Array): Blob {
  const copy = new ArrayBuffer(body.byteLength)
  new Uint8Array(copy).set(body)
  return new Blob([copy])
}

/** 413 的唯一响应形状：与 tRPC 的错误体保持同一外形，客户端不必为它写第二套解析。 */
function tooLargeResponse(): Response {
  return Response.json(
    { error: { message: "请求体过大", data: { code: "PAYLOAD_TOO_LARGE" } } },
    { status: 413 },
  )
}

/** `cause` 上带的业务文案（与 `fail.*` 的 `cause` 约定一致）。 */
function businessMessageOf(error: { cause?: unknown }): string | undefined {
  const cause = error.cause as { bizMessage?: unknown } | null | undefined
  return typeof cause?.bizMessage === "string" ? cause.bizMessage : undefined
}

/**
 * 从 formatter 入参里取 requestId。
 *
 * 不直接写参数类型：`errorFormatter` 的入参形状在 11.x 小版本间动过（`ctx` 是后加的），
 * 这里按「有就用、没有就省略」处理，避免和 tRPC 的类型定义硬绑。
 */
function requestIdOf(opts: unknown): string | undefined {
  const ctx = (opts as { ctx?: { requestId?: unknown } } | null | undefined)?.ctx
  return typeof ctx?.requestId === "string" && ctx.requestId.length > 0 ? ctx.requestId : undefined
}

/**
 * tRPC 接口层（Cordis 服务）。
 *
 * 为什么是 tRPC 而不是 Elysia 路由（见 `docs/features/ts-backend-migration/README.md`）：
 * 目标是「前后端不分离、按功能直接调后端」。tRPC 的 `createCallerFactory` 让服务端内部
 * 调用就是一次普通函数调用（不走网络、不走序列化），浏览器侧走 `httpBatchLink` 打到
 * 同一个 router —— **一份实现、一套鉴权、一套错误码**。
 *
 * 四条纪律：
 *
 * 1. **注册表是同名栈**，不是「单值 + previous 快照」。快照式回退会让后注册者的 disposer
 *    把已卸载的前一个复活，且再没人回收（静默泄漏，`inspect()` 也看不出来）。
 * 2. **router 运行期可增删**（`http.add()` 之后立刻生效，不需要重启监听）。
 *    tRPC 的 router 是不可变对象，所以每次变更都重建合并结果；`listen()` 之前必须定型
 *    这条约束**不适用**于 tRPC —— 与 Elysia 的「运行中 app.use 静默 404」是两件不同的事。
 * 3. **`listen()` 之前必须 `db.ready()`**：装配顺序错了要当场抛，不能等第一个请求
 *    打到「连接还没建」的库上，把装配缺陷伪装成运行时 500。
 * 4. **middleware 里 `next()` 不抛异常**（11.x 行为）：必须查 `result.ok`。写
 *    `try { await next() } catch {}` 在 v11 里永远进不了 catch，错误会原样穿过去 ——
 *    这就是 `guard` 存在的理由。
 */
export class Http extends Service {
  static provide = "http"
  static Config = Config
  /** 没有它，`ctx.db` 的读取会抛 `cannot get property "db" without inject`（实测 4.1.0）。 */
  static inject = ["db"]

  readonly config: HttpConfig
  /**
   * 供业务包构造 procedure 的 tRPC 实例。
   *
   * 在构造函数里赋值（不是类字段）：错误格式化要读 `this.config`。
   */
  readonly trpc: ReturnType<typeof createTrpc>
  /**
   * 语义错误 → tRPC 错误码的唯一翻译点。
   *
   * `http.procedure` 已经预置了它，**只有要用未翻译的原始 tRPC 行为时**才显式引用
   * （例如自己决定错误码的中间件层）。业务 procedure 里不要重复 `.use(guard)`。
   */
  readonly guard: HttpGuard
  /** `trpc.procedure.use(guard)` 的单次构造结果，供 `get procedure()` 复用。 */
  private readonly guarded: GuardedProcedure
  private readonly routes: RouteRegistry
  private readonly contexts: ContextRegistry
  private server: Bun.Server<undefined> | undefined
  /** 合并结果的缓存：注册表每次变更都 ++，读到时发现版本不一致就重算。 */
  private merged: { revision: number; router: AnyRouter } | undefined
  private revision = 0

  /**
   * 业务 procedure 的**默认底座**：已预置 `guard`，`await next()` 失败时会自动
   * 把 `platformError(kind)` 翻成对应的 tRPC 错误码。
   *
   * 为什么默认就带、而不是要求每个业务包写 `.use(ctx.http.guard)`：
   * 实测（`@trpc/server@11.28.3`）忘记 `.use(guard)` 时，procedure 里抛
   * `platformError("conflict")` 会得到 **500 INTERNAL_SERVER_ERROR**，
   * 而文案仍然是 `数据约束冲突` —— 状态码错了、文案对了，是最难排查的一种组合。
   * 「每个调用点都记得加」这种约定必然会有漏的，所以把正确的行为设为默认，
   * 想要未翻译的原始行为时用 `http.trpc.procedure`（例如自己决定错误码的中间件层）。
   */
  get procedure() {
    return this.guarded
  }

  /** `t.router` 的快捷入口。 */
  get router() {
    return this.trpc.router
  }

  /** `t.middleware` 的快捷入口。 */
  get middleware() {
    return this.trpc.middleware
  }

  constructor(ctx: Context, config: HttpConfig) {
    super(ctx, "http")
    this.config = config
    this.routes = new RouteRegistry(config.maxRoutersPerName)
    this.contexts = new ContextRegistry(config.maxContextFactoriesPerName)
    this.trpc = createTrpc(config)
    this.guard = this.trpc.middleware(async ({ next }) => {
      const result = await next()
      if (result.ok) {
        return result
      }
      // v11 的 `next()` 不抛异常，错误在 result.error 上；只有语义错误需要换码，
      // 其余（含 Zod、tRPC 自诊断）原样抛回，否则会把「参数非法」降级成 500。
      const cause = result.error.cause
      if (isPlatformError(cause)) {
        throw toTrpcError(cause)
      }
      throw result.error
    })
    // 预置 guard 的底座：必须在 this.guard 赋值之后构造。
    this.guarded = guardBase(this.trpc, this.guard)
    // 路由表与上下文工厂都不归 fiber 管（Service 字段在卸载后仍存活），
    // 重装插件必须从空表开始，否则旧插件的 router 会被新一代服务继续对外提供。
    ctx.effect(() => () => {
      this.routes.clear()
      this.contexts.clear()
      this.merged = undefined
      this.revision += 1
      void this.stop()
    })
  }

  /**
   * 登记一条 router，**注册名就是路径首段**（运行期生效，无需重启监听）。
   *
   * `add("iot", router({ assembly: router({ latest }) }))` 得到过程 `iot.assembly.latest`，
   * 服务端内部写 `caller.iot.assembly.latest()`，浏览器写 `POST /trpc/iot.assembly.latest`。
   *
   * 为什么把注册名塞进路径，而不是只当标签：
   *
   * 1. **按功能分模块本来就需要命名空间**。只当标签时，两个功能各有一个 `latest`
   *    就必然撞名（注册侧抛「已由…注册」），等于强迫所有功能共享一个扁平命名空间。
   * 2. **标签名与调用路径脱节会制造假象**。`add("iot", …)` 却要写 `caller.assembly.…`
   *    时，读代码的人无法从注册点推出调用点；排查 404 时更会以为「名字写错了」。
   * 3. **命名空间让冲突在结构上不可能**：不同注册名产生不同首段，两家功能各写各的
   *    子树即可，`RouteRegistry` 的重复检测只在同一命名空间内生效。
   *
   * 返回的退订函数必须交给 `ctx.effect`：裸调的话插件卸载后路由还在，
   * `handleRequest` 会继续把请求交给已卸载插件的实现 —— 静默。
   */
  add(name: string, router: AnyRouter): () => void {
    // 注册名直接进 URL 路径段：空格会被序列化成 `%20` 反查不到（实测 404），
    // 所以非法名必须在登记侧拦下，而不是等线上出现「路由存在但打不通」。
    if (!isProcedureSegment(name)) {
      throw new Error(
        `http: 注册名 "${name}" 不能作为路径段（只允许字母、数字、下划线、连字符、中文）`,
      )
    }
    // 包命名空间之前先校验它**确实是一个 tRPC router**：`t.router({ x: junk })`
    // 会先抛 tRPC 自己的 `"junk" is not a valid router or procedure`，
    // 那句话只说「某处不合法」，说不出「你给 http.add() 传错了参数」。
    procedurePathsOf(router)
    // 再算出真实过程名进注册表：重复检测必须在**最终路径**上做，
    // 否则 `add("iot", r({a}))` 与 `add("x", r({iot: r({a})}))` 会被判为不冲突。
    const namespaced = this.trpc.router({ [name]: router })
    const off = this.routes.add(name, namespaced)
    this.revision += 1
    let released = false
    return () => {
      if (released) return
      released = true
      off()
      this.revision += 1
    }
  }

  /** 登记一个调用上下文工厂（鉴权 / 租户解析插件用）。 */
  useContext(name: string, factory: ContextFactory): () => void {
    const off = this.contexts.add(name, factory)
    this.revision += 1
    let released = false
    return () => {
      if (released) return
      released = true
      off()
      this.revision += 1
    }
  }

  /**
   * 当前生效的合并 router（注册表变更后自动重建）。
   *
   * 空注册表必须用 `router({})` 起底，**不能**写 `mergeRouters()`：
   * `mergeRouters(...list)` 用 `list.reduce(fn, defaultFormatter)` 汇总配置，
   * 零参数时 reducer 一次都不跑，初始值 `defaultFormatter` 直接胜出 ——
   * 结果是「一个 router 都没注册」时 `errorFormatter` 被静默丢掉，
   * 未注册路径的 404 就没有 `requestId`（其余路径都正常，很难联想到是空表）。
   * `router({})` 走 initTRPC 的配置，formatter 保留。
   */
  get currentRouter(): AnyRouter {
    if (this.merged === undefined || this.merged.revision !== this.revision) {
      const entries = this.routes.effective()
      const merged =
        entries.length === 0
          ? this.trpc.router({})
          : this.trpc.mergeRouters(...entries.map((entry) => entry.router))
      this.merged = { revision: this.revision, router: merged }
    }
    return this.merged.router
  }

  /**
   * 造一个**进程内** caller：`await caller.x()` 是普通函数调用，不建连接、不经序列化。
   *
   * 这是「前后端不分离」的落地点：`backend/service.ts` 的逻辑被 router 包一层，
   * 服务端自己要用同一个能力时走 caller，而不是 `fetch('http://localhost/...')`。
   *
   * 注意 caller **仍然跑 middleware**（鉴权、租户），所以传进来的 `context` 必须是
   * 真实身份；用 `ANONYMOUS_CONTEXT` 调需要登录的过程会拿到 401，这是对的。
   *
   * ## 热注册可见（不是快照）
   *
   * 返回的是**按路径延迟解析**的代理，不是 `createCallerFactory(currentRouter)`
   * 那一刻的快照。实测（`@trpc/server@11.28.3`）快照式 caller 在 `add()` 之后仍只认旧表，
   * 报 `No procedure found on path "x"`。后果在插件热重载时最明显：插件被卸载又装回，
   * 路由表 revision 变了，而服务里存着的 caller 还指向旧表 —— 表现为「代码明明在、
   * 重启前还好用、热重载后静默 404」。HTTP 侧不会出现这个症状，所以极难定位。
   *
   * 每次访问都按当前 revision 解析（revision 没变时复用同一实例，不重复展开过程表）。
   *
   * ## 路径语义
   *
   * `add(name, router)` 把注册名包成路径首段，所以调用路径 = 注册名 + router 内部嵌套结构：
   * `add("iot", router({ assembly: ... }))` 写 `caller.iot.assembly.…`，
   * HTTP 侧就是 `POST /trpc/iot.assembly.…`。两者永远一致，不需要心算一次映射。
   * 想确认某个名字到底暴露了哪些过程，用 `procedureNames()`。
   */
  caller<TRouter extends AnyRouter = AnyRouter>(context: CallContext) {
    const requestContext = context as HttpRequestContext
    type CallerInstance = Record<string, any>
    let cached: { revision: number; instance: CallerInstance } | undefined
    const instance = (): CallerInstance => {
      if (cached === undefined || cached.revision !== this.revision) {
        cached = {
          revision: this.revision,
          instance: this.trpc.createCallerFactory(this.currentRouter)(requestContext) as CallerInstance,
        }
      }
      return cached.instance
    }
    /**
     * 沿路径取当前 caller 上的节点。
     *
     * 中间层判据必须是「对象**或函数**」：tRPC v11 的 `createCallerFactory` 用
     * `createRecursiveProxy` 造嵌套 router，**每一层 router 节点本身是个函数**
     * （`typeof === "function"`），过程才是它上面的属性。只判 `typeof === "object"`
     * 会在第一段就返回 `undefined`，`apply` 取不到方法 →
     * `No procedure found on path "probe,ok"`（10 条用例全红）。
     */
    const resolve = (path: readonly string[]): unknown => {
      let node: unknown = instance()
      for (const key of path) {
        if (node === null || (typeof node !== "object" && typeof node !== "function")) return undefined
        node = (node as Record<string, unknown>)[key]
      }
      return node
    }
    /**
     * 每一层都是一个「可调用的空函数」代理：
     * - `get` 返回下一层的代理（保持懒解析）；
     * - `apply` 时才解析真实函数并调用，`this` 绑到它所在的那一层。
     *
     * `then` 必须特殊处理：否则 `await caller.x()` 会拿到一个代理函数当 thenable，
     * 被 Promise 反复调用，表现为挂起或死循环。
     */
    const make = (path: readonly string[]): any =>
      new Proxy(function proxyNode() {} as unknown as object, {
        get(_target, property) {
          if (typeof property === "symbol") return undefined
          if (property === "then") {
            const value = resolve(path) as { then?: unknown } | undefined
            return typeof value?.then === "function" ? (value as PromiseLike<unknown>).then.bind(value) : undefined
          }
          return make([...path, property])
        },
        has(_target, property) {
          return typeof property === "string" && resolve([...path, property]) !== undefined
        },
        apply(_target, _thisArg, args: readonly unknown[]) {
          const name = path[path.length - 1]
          if (name === undefined) {
            throw new Error("http: caller 本身不能当函数调用（要写成 caller.<router>.<procedure>()）")
          }
          const owner = resolve(path.slice(0, -1)) as Record<string, unknown> | undefined
          const method = owner?.[name]
          if (typeof method !== "function") {
            // 与 tRPC 自己抛的一致：路径用逗号连接，前端拿到的是 NOT_FOUND 而不是 TypeError。
            throw new TRPCError({
              code: "NOT_FOUND",
              message: `No procedure found on path "${path.join(",")}"`,
            })
          }
          return Reflect.apply(method, owner, args as unknown[])
        },
      })
    // 返回类型用 tRPC 自己的 `RouterCaller` 推导，而不是 `createCallerFactory<AnyRouter>`：
    // 后者要求泛型实参满足 `RouterRecord`，`AnyRouter` 的 `_def.record` 是 `Router<any, any>`，
    // 索引签名对不上（实测 TS2344）。这里直接取 router 记录上的装饰结果，类型与真实调用一致。
    return make([]) as ReturnType<CallerOf<TRouter>>
  }

  /** 已注册的过程名（诊断用，合并后的样子）。 */
  procedureNames(): string[] {
    return this.routes.procedureNames()
  }

  /**
   * 裸注册表。
   *
   * 只给两类调用方用：诊断工具，以及**要绕过 `add()` 命名空间的测试**。
   * 业务代码一律走 `add()`：直接向注册表塞裸 router 会跳过命名空间，
   * 让「不同功能各有一个 latest」再次变成冲突 —— 那正是 `add()` 要解决的问题。
   */
  get routeRegistry(): RouteRegistry {
    return this.routes
  }

  /**
   * 处理一个 `Request`，返回 `Response`。浏览器侧与测试都从这里进。
   *
   * 不自己拼 URL：`fetchRequestHandler` 用 `endpoint` 校验前缀，前缀不匹配会 404，
   * 这样「挂到 `/other` 上」是显式失败而不是静默匹配。
   */
  async handleRequest(request: Request): Promise<Response> {
    // 第一道：声明值超限直接拒，连读都不用读（最常见的情况，省一次读盘）。
    const declared = Number(request.headers.get("content-length") ?? "")
    if (Number.isFinite(declared) && declared > this.config.maxBodyBytes) {
      return tooLargeResponse()
    }
    // 第二道：没有声明（chunked）时按上限边读边计数。只信声明等于给了一条绕过路径。
    const read = await readBodyCapped(request, this.config.maxBodyBytes)
    if (read.tooLarge) {
      return tooLargeResponse()
    }
    // 重建 Request 携带已读出的字节：tRPC 的 fetch adapter 还要再读一次请求体，
    // 原始流已被消费掉，不重建会拿到空 body（症状是「参数全是 undefined」）。
    const normalized = read.body === undefined ? request : new Request(request, { body: bodyInitOf(read.body) })
    const requestId = crypto.randomUUID()
    const response = await fetchRequestHandler({
      endpoint: this.config.endpoint,
      req: normalized,
      router: this.currentRouter,
      createContext: async () => ({ ...(await this.contexts.build(normalized)), requestId }),
    })
    // 追踪号回写响应头：用户截图/报错里带上它就能对上服务端日志。
    // 某些运行时给的是不可变 Response，改不动就算了，不影响响应本身。
    try {
      response.headers.set("x-request-id", requestId)
    } catch {
      // 忽略：头不可写时仍以响应体里的 requestId 为准。
    }
    return response
  }

  /**
   * 开始监听。**之前必须 `db.ready()`**：装配顺序错了当场抛。
   *
   * `port: 0` 由系统分配（测试用），真实端口从返回值读。
   */
  async listen(port: number, options: { hostname?: string } = {}): Promise<HttpAddress> {
    if (this.server !== undefined) throw new Error("http: 已经监听中，先 stop() 再换端口")
    if (this.config.requireDatabaseReady) this.assertDatabaseReady()
    const hostname = options.hostname ?? this.config.hostname
    const server = Bun.serve({
      port,
      hostname,
      fetch: (request) => this.handleRequest(request),
    })
    this.server = server
    // `bun-types` 把 `port` 声明成 `number | undefined`（Unix socket 情形）。
    // 走到这里的都是 TCP 监听，端口必然存在；读不到就是运行时缺陷，不能猜一个默认值。
    const bound = server.port
    if (bound === undefined) throw new Error("http: 监听成功但读不到端口（不是 TCP 监听？）")
    return { hostname, port: bound, url: `http://${hostname}:${bound}${this.config.endpoint}` }
  }

  /** 停止监听；未监听时是空操作（幂等，卸载路径可以直接调）。 */
  async stop(): Promise<void> {
    const server = this.server
    if (server === undefined) return
    this.server = undefined
    await server.stop(true)
  }

  /** 当前监听地址；未监听为 `undefined`。 */
  get address(): HttpAddress | undefined {
    const server = this.server
    if (server === undefined) return undefined
    const port = server.port
    if (port === undefined) return undefined
    return {
      hostname: this.config.hostname,
      port,
      url: `http://${this.config.hostname}:${port}${this.config.endpoint}`,
    }
  }

  /** 诊断快照：路由栈深度、过程名、上下文工厂、监听状态。 */
  inspect(): {
    endpoint: string
    listening: boolean
    routers: Record<string, number>
    procedures: string[]
    contextFactories: Record<string, number>
  } {
    return {
      endpoint: this.config.endpoint,
      listening: this.server !== undefined,
      routers: this.routes.inspect(),
      procedures: this.procedureNames(),
      contextFactories: this.contexts.inspect(),
    }
  }

  /**
   * 装配顺序断言。
   *
   * 判据形状而不是 `instanceof Db`：本包不该依赖 `platform-db` 的类（那会让
   * 「换掉 db 包」变成不可能）。有 `isReady === true` 就够了；`isReady` 是 getter
   * 而不是方法，正是 `platform-db` 刻意避开的同名陷阱。
   */
  private assertDatabaseReady(): void {
    const db = (this.ctx as unknown as { db?: { isReady?: unknown } }).db
    if (db === undefined || db === null) {
      throw new Error("http: listen() 之前必须先装配 database 服务（ctx.db 不存在）")
    }
    const ready = db.isReady
    if (typeof ready === "function") {
      // 读到函数说明对方把 `isReady` 写成了方法 —— 这种装配断言会永远为真，必须拒绝。
      throw new Error("http: db.isReady 是方法而不是状态，无法判定连接是否就绪（应为 getter）")
    }
    if (ready !== true) throw new Error("http: listen() 之前必须 await db.ready()")
  }
}

declare module "@deepseek-ai/cordis" {
  interface Context {
    http: Http
  }
}

export const name = "zjarlin/http"
export const provide = "http"

/**
 * 插件入口。
 *
 * 只建服务，**不 listen、不注册路由**：路由是各功能插件的事，监听是宿主装配的事。
 * 在 `apply` 里 listen 会让「装哪个插件」决定「谁先占端口」，测试也无法只装配不监听。
 */
export function apply(ctx: Context, config: HttpConfig): void {
  ctx.plugin(Http, config)
}

export default { name, provide, Config, apply }

/** 供宿主/测试确认「注册进去的 router 到底暴露了哪些过程」，避免自己递归 tRPC 内部结构。 */
export { procedurePathsOf as routesOf }

/** 类型辅助：从某个 router 推导 caller 类型（Eden 替代品，见 `contract.ts` 的用法）。 */
export type RouterContext<T extends AnyRouter> = inferRouterContext<T>

/** `RouteEntry` 只供诊断与测试读取。 */
export type { RouteEntry }
