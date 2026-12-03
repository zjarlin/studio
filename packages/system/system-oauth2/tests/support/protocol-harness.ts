/**
 * 协议端点用例的**调用台**：把「造服务 → 造控制器 → 打一条请求」这三步收在一处。
 *
 * ## 为什么要有它
 *
 * 五条端点的判据分三份用例（`protocol-token` / `protocol-user` / `protocol-route`），
 * 而每一条都长成「建库 → 种几行 → 组一个 `OAuth2ProtocolService` → 取
 * `controller.routeApp` → `handle()` 一条请求 → 断言返回值」。
 * 把这段抄三遍，第一份夹具改一个形参（比如将来 `OAuth2ProtocolService` 多一个端口）
 * 就要改三处 —— 而漏改的那份不会编译失败（它只是少传一个参数，TS 会说「参数不够」
 * 才算好；若新参数可选，就是一次静默的行为分叉）。
 *
 * ## 为什么走 `routeApp.handle()` 而不是直接调 service
 *
 * 有**四条**判据只存在于路由层，直接调 service 一条都测不到：
 *
 * | 判据 | 在哪 |
 * | --- | --- |
 * | 缺参 400 的三档文案（`请求参数 grant_type 不能为空`） | 控制器 |
 * | `/user/*` 的裸 401 + `WWW-Authenticate: Bearer` | 控制器 |
 * | `/user/*` 成功响应要自己包信封（`rawResponse` 路由） | 控制器 |
 * | `expectations` 之外的端点**不注册** | 控制器 |
 *
 * 反过来，`handle()` 会把业务错误重建成「带符号的普通 Error」（见
 * `platform-http` 的 `ROUTE_BUSINESS_CODE`），所以断言错误码要经
 * {@link failureOf} 读**符号**，不能读 `error.code` —— 后者在业务错误上是
 * `undefined`，在 `pg` 的驱动错上是 `'23505'`。
 */
import { isRawRouteResponse, type RouteApp } from '@zjarlin/platform-http/backend'
import type { LoginPrincipal } from '@zjarlin/platform-http/shared'
import type { Db } from '@zjarlin/grm-db/backend'
import type { AuthProfileUpdate, AuthRepository, AuthUser, PasswordPort } from '@zjarlin/system-auth/backend'
import { OAuth2ProtocolController } from '../../backend/controller/protocol-controller.ts'
import { OAuth2ProtocolService } from '../../backend/service/protocol-service.ts'
import { openProtocolSqlite, insertClient, type ProtocolDatabase } from './protocol-database.ts'
import { passwordOf, repositoryOf, type PasswordStub, type RepositoryStub, type StubUser } from './ports.ts'

/** 业务码错误的层间符号（与 `system-api` 的 `LEGACY_BUSINESS_CODE` 同一个）。 */
const BUSINESS_CODE = Symbol.for('zjarlin.platform-http.business-code')

/** 一次调用的形状：`query` 是**已编码**的查询串（不经 `URLSearchParams` 重排）。 */
export interface CallInit {
  readonly method?: string
  /** 已编码的查询串，不带 `?`。 */
  readonly query?: string
  /** `Authorization` 头的原值（调用方自己写 `Bearer `）。 */
  readonly authorization?: string
  /** 请求体原文。给了就必须同时给 `contentType`，否则测的就是「没 Content-Type」。 */
  readonly body?: string
  readonly contentType?: string
  /**
   * 已登录的主体。
   *
   * 五条端点里只有 `/authorize` 走本层的鉴权切面（实测匿名回
   * `401 未登录或令牌已失效` 信封），所以只有它需要这个参数；其余四条自带凭据。
   */
  readonly principal?: LoginPrincipal | null
}

/**
 * 一个可用的协议端点小程序：夹具 + 服务 + 路由表。
 *
 * 三个端口（`repository` / `password` / `repo` 记录）都露出来：`/token` 的
 * 「用户不存在也跑一次 verify」与 `/user/update` 的「校验失败一行都没改」
 * 是**桩的记录**才是判据的地方（见 `ports.ts` 的说明）。
 */
export interface ProtocolHarness {
  readonly fixture: ProtocolDatabase
  readonly db: Db
  readonly service: OAuth2ProtocolService
  readonly app: RouteApp
  readonly repository: RepositoryStub
  readonly password: PasswordStub
  /** 打一条请求；返回 `handle()` 的原值（信封对象或 {@link RawRoutePayload}）。 */
  call(path: string, init?: CallInit): Promise<unknown>
  dispose(): Promise<void>
}

/** 真实的五个客户端里本层用得上的三行（`c` / `m2cf27a` 是禁用行，判据在路由用例里）。 */
export const SEED_CLIENTS = [
  {
    // `default`：五种 grant 全开、两个 scope、`secret='admin123'`（真库值）。
    clientId: 'default',
    status: 1,
    secret: 'admin123',
    authorizedGrantTypes: '["password", "authorization_code", "implicit", "refresh_token", "client_credentials"]',
    scopes: '["user.read", "user.write"]',
  },
  {
    // `ci`：白名单里只有 `g`（一个不存在的 grant），`scopes` 只有 `s`。
    clientId: 'ci',
    status: 1,
    secret: 'sec',
    authorizedGrantTypes: '["g"]',
    scopes: '["s"]',
  },
  {
    // `cid1`：`secret` 是 NULL —— 「任何值都不匹配」，连空串也不行（那一档是缺参 400）。
    clientId: 'cid1',
    status: 1,
    secret: null,
    authorizedGrantTypes: null,
    scopes: null,
  },
  {
    // `c`：禁用。
    clientId: 'c',
    status: 0,
    secret: null,
    authorizedGrantTypes: null,
    scopes: null,
  },
] as const

export interface HarnessOptions {
  /** 用哪个库：不给就现开一个内存 sql.js（用例默认）。 */
  readonly fixture?: ProtocolDatabase
  /** 客户端种子：默认 {@link SEED_CLIENTS}；空数组表示一条都不种。 */
  readonly clients?: readonly (typeof SEED_CLIENTS)[number][]
  /** 仓储桩里的用户：`/token` 的 `password` grant 与 `/user/update` 的用户存在性用它。 */
  readonly users?: readonly StubUser[]
  /** 已经是 `AuthRepository` 形状的桩：给这个就忽略 `users`（用来验「不该调的成员被调了」）。 */
  readonly repository?: AuthRepository
}

/**
 * 建一个小程序。
 *
 * `clients` 用 `readonly (typeof SEED_CLIENTS)[number][]` 而不是 `ClientSeedRow[]`：
 * 本文件只种真库里那几行，多一个字段就说明有人在种「世上不存在的客户端」，
 * 那种数据能让用例通过但证明不了产品行为。
 */
export async function openProtocolHarness(options: HarnessOptions = {}): Promise<ProtocolHarness> {
  const fixture = options.fixture ?? (await openProtocolSqlite())
  const ownsFixture = options.fixture === undefined
  for (const client of options.clients ?? SEED_CLIENTS) {
    await insertClient(fixture.db, {
      clientId: client.clientId,
      status: client.status,
      secret: client.secret,
      authorizedGrantTypes: client.authorizedGrantTypes,
      scopes: client.scopes,
    })
  }
  const repository = options.repository === undefined
    ? repositoryOf(options.users ?? [])
    : { repository: options.repository, updates: [], lookups: [] }
  const password = passwordOf()
  const service = new OAuth2ProtocolService(
    repository.repository as AuthRepository,
    password.port as PasswordPort,
    fixture.db,
  )
  const app = new OAuth2ProtocolController(service).routeApp
  return {
    fixture,
    db: fixture.db,
    service,
    app,
    repository: repository as RepositoryStub,
    password,
    async call(path, init = {}) {
      const query = init.query === undefined ? '' : `?${init.query}`
      const url = `http://localhost/admin-api${path}${query}`
      const headers: Record<string, string> = {}
      if (init.authorization !== undefined) headers.authorization = init.authorization
      if (init.contentType !== undefined) headers['content-type'] = init.contentType
      const request = new Request(url, {
        method: init.method ?? 'GET',
        headers,
        ...(init.body === undefined ? {} : { body: init.body }),
      })
      return app.handle({
        request,
        path,
        query: new URL(url).searchParams,
        // 四条端点（`check-token` / `token` / `user/*`）**不走**本层的主体：它们的
        // 凭据是 client 密钥与 OAuth2 访问令牌。只有 `/authorize` 要登录态 ——
        // 缺省给「未登录」，要验那一侧就显式传 `principal`。
        context: { principal: init.principal ?? null, visitTenantId: 2002 },
      })
    },
    async dispose() {
      if (ownsFixture) await fixture.dispose()
    },
  }
}

/** `handle()` 交回来的原样响应（`rawResponse` 路由）。 */
export interface RawPayload {
  readonly status: number
  readonly headers: Headers
  readonly text: string
  /** `text` 解析成 JSON；空体时是 `null`（不是 `undefined`）。 */
  readonly json: unknown
}

/** 把 `handle()` 的返回值归一成两种可断言的形状之一。 */
export function envelopeOf(result: unknown): Record<string, unknown> {
  if (isRawRouteResponse(result)) {
    throw new Error('这条路由是 rawResponse，响应在 Response 里 —— 用 rawOf()')
  }
  return result as Record<string, unknown>
}

/** 解一条 `rawResponse` 路由的响应。 */
export async function rawOf(result: unknown): Promise<RawPayload> {
  if (!isRawRouteResponse(result)) {
    throw new Error(`期望 rawResponse，拿到 ${JSON.stringify(result)}`)
  }
  const response = result.response
  const text = await response.text()
  return {
    status: response.status,
    headers: response.headers,
    text,
    json: text.length === 0 ? null : JSON.parse(text),
  }
}

/** 一次失败的三种可断言字段。三个**不同时**有值，判据见各用例。 */
export interface Failure {
  /** 业务码（`1002020000` 这种）；平台错误上是 `undefined`。 */
  readonly businessCode: number | undefined
  /** 平台错误的类别（`validation` / `authentication` / …）；业务错误上是 `undefined`。 */
  readonly kind: string | undefined
  readonly message: string
}

/**
 * 抓一次失败。
 *
 * 刻意**不**断言 `status`：`handle()` 抛出来的是错误对象，HTTP 码由适配器在
 * 外层决定（业务码恒 200）。在这里断言 `status` 会把「适配器怎么写」混进
 * 「端点判什么」—— 那两件事各有各的用例（`legacy-app` 的与这里的）。
 */
export async function failureOf(promise: Promise<unknown>): Promise<Failure> {
  try {
    await promise
  } catch (error: unknown) {
    const shaped = error as Record<symbol, unknown> & { message?: unknown; kind?: unknown }
    const code = shaped[BUSINESS_CODE]
    return {
      businessCode: typeof code === 'number' ? code : undefined,
      kind: typeof shaped.kind === 'string' ? shaped.kind : undefined,
      message: String(shaped.message ?? ''),
    }
  }
  throw new Error('期望抛错，但调用成功了')
}

/** 断言面：成功一次（信封里的 `data`）。 */
export function dataOf(result: unknown): unknown {
  return envelopeOf(result).data
}

/** 断言面：成功的业务信封（`code:0` / `msg:''`）。 */
export function expectSuccess(result: unknown): unknown {
  const envelope = envelopeOf(result)
  if (envelope.code !== 0) {
    throw new Error(`期望成功信封，拿到 code=${String(envelope.code)} msg=${String(envelope.msg)}`)
  }
  return envelope.data
}

/** 一个用户的**全部**列（`/user/update` 要验「改完之后哪些列变、哪些不变」）。 */
export async function userRowOf(db: Db, id: number): Promise<Record<string, unknown>> {
  const result = await db.connection().query<Record<string, unknown>>(
    'select * from system_users where id = ?',
    [id],
  )
  const row = result.rows[0]
  if (row === undefined) throw new Error(`没有 id=${id} 的用户`)
  return row
}

/** `system_users` 里 `update_time` 的文本（`/user/update` 每次都要变）。 */
export async function updateTimeOf(db: Db, id: number): Promise<unknown> {
  return (await userRowOf(db, id)).update_time
}

/**
 * 一个已登录主体（`/authorize` 用）。
 *
 * 权限与角色给空数组而不是编一份：`/authorize` 只判「有没有登录」，一个成员的
 * 权限列表进不了任何判据 —— 编一份会让读用例的人以为它被检查过。
 */
export function principalOf(userId = 1, tenantId = 2002): LoginPrincipal {
  return { userId, userType: 2, tenantId, permissions: [], roles: [] }
}

export type { AuthProfileUpdate, AuthUser, Db }
