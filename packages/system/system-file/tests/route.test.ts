/**
 * `/infra/file` 八条路由的**协议**契约：端点命中、两个开关的标注、参数解析、
 * 逐字文案、条件请求与 Range 的响应头。
 *
 * 服务层是**记录实现**（不碰库）：这一份要证明的是「HTTP 怎么翻成语义」。
 * 「语义怎么落库」由宿主的 `backend-ts/tests/contracts/file.test.ts` 在真 sql.js
 * 上守 —— 分开之后，改 SQL 时这一份不必跟着变，也能精确断言
 * 「参数解析失败时根本没碰服务」。
 *
 * 进度服务用**真的** `PlatformFileUploadProgressService`（生产实现）+ `InMemoryCacheStore`
 * 这一个测试替身存储：进度逻辑一行不替，只把 `platform_cache_entry` 换成 `Map`。
 * 这样这份用例仍然不需要数据库，而「文本两句话」「SSE 帧序」验的却是真实现。
 *
 * 全部文案与响应头来自 182 上 JVM 生产容器的实测（`/root/wt-probe/f8.py` …
 * `f19.py`），逐条依据见 `backend/route.ts` 与 `backend/service/file-content.ts`
 * 的文件头。**这一份是快照**：用例不该为了让实现变绿而改动，改了要先回 182 重打。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { isRawRouteResponse } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED, ROUTE_BUSINESS_CODE, type HttpPlugin } from '@zjarlin/platform-http/backend'
import {
  FILE_NOT_EXISTS,
  FileApplicationService,
  InMemoryCacheStore,
  PlatformFileUploadProgressService,
  fileHttpPlugin,
  storedFileResponse,
  type FileUploadInput,
  type StoredFileView,
} from '../backend/index.ts'

/** 内容端点那份 20 字节样本（就是 `f15.py` 里 `cond.bin` 的长度）。 */
const CONTENT_BYTES = new TextEncoder().encode('0123456789abcdefghij')

/** 落库时间列的形状：`yyyy-MM-dd HH:mm:ss` 的 **UTC 墙钟**（不是 ISO，也不带小数）。 */
const CONTENT_TIME = '2026-11-24 22:49:52'

/** `hello` 的 SHA-256 —— 拿一个**外部**常量比，而不是用被测的 `sha256Hex()` 自证。 */
const HELLO_SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'

/**
 * `content/:id` 用的那一行。
 *
 * `url` 不在库里（Kotlin 是 `@Formula`），这里照样给出来 —— 视图契约就是这么定的。
 */
function fileOf(id: string, overrides: Partial<StoredFileView> = {}): StoredFileView {
  return {
    id,
    createTime: CONTENT_TIME,
    updateTime: CONTENT_TIME,
    name: 'cond.bin',
    path: 'probe/2026/11/24/cond.bin',
    size: CONTENT_BYTES.byteLength,
    type: 'text/plain',
    publicAccess: true,
    contentSha256: 'a'.repeat(64),
    url: `/infra/file/content/${id}`,
    ...overrides,
  }
}

/**
 * 记录型业务服务：只证明「协议怎么翻成调用」，不碰库。
 *
 * `upload()` 造的行**刻意**不含日期分区（`<directory>/yyyy/MM/dd/<uuid>`）：
 * 那是服务层的判据，在宿主契约用例里对真库验。这里只用 `directory + name`
 * 拼一个可读的 `path`，让「目录从哪里来」这件事在协议层可见。
 */
class RecordingFileService extends FileApplicationService {
  readonly uploads: FileUploadInput[] = []
  readonly deleted: string[] = []
  readonly contentRequests: { readonly id: string; readonly publicOnly: boolean }[] = []
  readonly rangeRequests: {
    readonly id: string
    readonly start: number
    readonly endInclusive: number
    readonly publicOnly: boolean
  }[] = []
  /** `content/:id` 的那一行；`null` 表示「库里没有这条 id」。 */
  row: StoredFileView | null = null
  private nextId = 7

  override async upload(input: FileUploadInput): Promise<StoredFileView> {
    this.uploads.push(input)
    const id = String(this.nextId)
    this.nextId += 1
    const name = input.name ?? `file-${id}`
    return fileOf(id, {
      name,
      path: input.directory === null ? name : `${input.directory}/${name}`,
      size: input.contentLength,
      type: input.contentType,
      publicAccess: input.publicAccess,
      contentSha256: input.contentSha256,
    })
  }

  override async find(id: string): Promise<StoredFileView> {
    if (this.row === null || this.row.id !== id) {
      throw businessFailure(FILE_NOT_EXISTS, '文件不存在')
    }
    return this.row
  }

  override async findContent(id: string, publicOnly: boolean): Promise<StoredFileView> {
    this.contentRequests.push({ id, publicOnly })
    const file = await this.find(id)
    if (publicOnly && !file.publicAccess) {
      throw businessFailure(FILE_NOT_EXISTS, '文件不存在')
    }
    return file
  }

  /**
   * 内容端点走的是这一条（不是 `findContent`）：它要**毫秒精度**的时间基。
   *
   * 默认实现（基类）回落成 `findContent` + `modifiedTimeText: undefined`，会把
   * `ETag` 打回「截到秒」—— `detailTimeRequests` 让用例能断言路由确实走了这一条。
   */
  readonly detailTimeRequests: string[] = []
  /** 覆盖 {@link findContentDetail} 返回的时间基；`undefined` 表示不覆盖（回落到视图）。 */
  modifiedTimeText: string | undefined = undefined

  override async findContentDetail(
    id: string,
    publicOnly: boolean,
  ): Promise<{ readonly file: StoredFileView; readonly modifiedTimeText: string | undefined }> {
    this.detailTimeRequests.push(id)
    const file = await this.findContent(id, publicOnly)
    return { file, modifiedTimeText: this.modifiedTimeText }
  }

  override async readContent(id: string, publicOnly: boolean): Promise<Uint8Array> {
    await this.findContent(id, publicOnly)
    return CONTENT_BYTES
  }

  override async readContentRange(
    id: string,
    start: number,
    endInclusive: number,
    publicOnly: boolean,
  ): Promise<Uint8Array> {
    this.rangeRequests.push({ id, start, endInclusive, publicOnly })
    await this.findContent(id, publicOnly)
    return CONTENT_BYTES.slice(start, endInclusive + 1)
  }

  override async delete(id: string): Promise<boolean> {
    this.deleted.push(id)
    return true
  }
}

/**
 * 服务层会抛的业务码错误。
 *
 * 用 `Object.assign` 造而不是 `businessError()`：`route-app` 的 `onError` 只看
 * 符号 {@link ROUTE_BUSINESS_CODE}（跨包 `instanceof` 在 Elysia 的序列化之后
 * 已经失效），这里复刻的正是它在处理器里能看到的那个形状。
 */
function businessFailure(code: number, message: string): Error {
  return Object.assign(new Error(message), { [ROUTE_BUSINESS_CODE]: code })
}

/** 一次调用要的可选位。`body` 允许字节，multipart 用例要用它。 */
interface CallInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  /**
   * 请求体：文本（JSON）或原始字节（multipart）。
   *
   * 不写 `BodyInit`：本包的 `lib` 只有 `ESNext`（没有 DOM），那个类型名在这里
   * 根本不存在。`string | Uint8Array` 是 `Request` 构造器真正接受的两个成员。
   */
  readonly body?: string | Uint8Array | undefined
  /** 原始查询串（**不**重新编码，重复键顺序照发）。 */
  readonly query?: string
  /** 已鉴权的上下文；缺省是匿名（`{}`）。 */
  readonly context?: Record<string, unknown>
  /**
   * 适配器改写方法之前的原始方法。
   *
   * `HEAD` 在旧协议里由 `AutoHeadResponse` 重派成 `GET`（`legacy-app` 就是这么做的），
   * 所以「HEAD 的请求」在这一层就是「`method: 'GET'` + `originalMethod: 'HEAD'`」——
   * 这一份要复刻的正是那个形状，不能直接发 `method: 'HEAD'`：Elysia 在
   * `aot: false` 下不派生 HEAD，会先 404，测出来的就不是适配器转发之后的样子。
   */
  readonly originalMethod?: string
}

/** 用例里的登录主体（路由层只判「有没有」）。 */
const AUTHORIZED = { principal: { userId: 1, tenantId: "0" }, visitTenantId: "0", accessToken: null }

/**
 * 发一条请求。
 *
 * URL **不带** `/admin-api` 前缀：`platform-http` 转发给路由的请求就是
 * `http://localhost${path}`（`urlOf()`），而 `content/:id` 按**第 4 段**取 id ——
 * 多一段前缀会把下标整体挪一位，测到的就不是生产形状。
 */
async function call(app: HttpPlugin, path: string, init: CallInit = {}): Promise<unknown> {
  const query = init.query ?? ''
  const request = new Request(`http://route.test${path}${query.length === 0 ? '' : `?${query}`}`, {
    method: init.method ?? 'GET',
    ...(init.headers === undefined ? {} : { headers: init.headers }),
    ...(init.body === undefined ? {} : { body: init.body }),
  })
  return app.handle({
    request,
    path,
    query: new URLSearchParams(query),
    // 缺省给**登录主体**：`defineHttpPlugin` 自动装上了「非匿名路由需要主体」的切面，
    // 匿名上下文会得到 401（以前这里缺省 `{}` 而端点全部 200 —— 那正是漏洞本身）。
    // 需要匿名上下文的分支自己显式传 `context: {}`。
    context: init.context ?? AUTHORIZED,
    ...(init.originalMethod === undefined ? {} : { originalMethod: init.originalMethod }),
  })
}

/** 期待抛出平台错误（`validation` / `notFound` 那一支）。 */
async function failureOf(
  run: Promise<unknown>,
): Promise<{ readonly kind: string; readonly status: number; readonly message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind, status: caught.status, message: caught.message }
}

/** 期待抛出业务码错误，回它的 `code` 与文案。 */
async function businessFailureOf(
  run: Promise<unknown>,
): Promise<{ readonly code: number; readonly message: string }> {
  const caught = await run.catch((error: unknown) => error)
  const code = (caught as Record<symbol, unknown> | null | undefined)?.[ROUTE_BUSINESS_CODE]
  if (typeof code !== 'number') {
    throw new Error(`期待业务码错误，实际是：${String(caught)}`)
  }
  return { code, message: caught instanceof Error ? caught.message : String(caught) }
}

/** 一条 multipart part 的声明。`fileName` / `fileNameBytes` 出现即「文件 part」。 */
interface PartSpec {
  readonly name: string
  readonly fileName?: string
  /**
   * `filename` 的**原始字节**，绕开字符串编码。
   *
   * 存在的唯一理由是「客户端可能发非 UTF-8 的字节」这一问（`f20.py` 的第三问：
   * `café.txt` 用 latin1 的 `E9` 发）。写成字符串就只能发 UTF-8，而那条用例
   * 要证明的正是「非法序列怎么被替换」。
   */
  readonly fileNameBytes?: Uint8Array
  readonly contentType?: string
  readonly body: string | Uint8Array
}

const encoder = new TextEncoder()

/**
 * 拼一份 multipart 请求体（**手工拼**，不用 `FormData`）。
 *
 * 用 `FormData` 会把 `File.type` 改写成 `text/plain;charset=utf-8`，而本仓那份
 * 自有解析器存在的理由正是「不吃这个改写」（见 `@zjarlin/platform-http/backend` 的
 * `multipart.ts` 文件头 —— 它原先住在本包，2026-11 因第二个消费者出现而下沉）。
 * 用例要往协议里喂的，就是**客户端真实发出来的**那几行字节。
 */
function multipartOf(
  parts: readonly PartSpec[],
  boundary = 'probe-boundary',
): { readonly body: Uint8Array; readonly contentType: string } {
  const chunks: Uint8Array[] = []
  for (const part of parts) {
    const disposition = dispositionOf(part)
    const contentType = part.contentType === undefined ? '' : `\r\nContent-Type: ${part.contentType}`
    chunks.push(encoder.encode(`--${boundary}\r\n`))
    chunks.push(disposition)
    chunks.push(encoder.encode(`${contentType}\r\n\r\n`))
    chunks.push(typeof part.body === 'string' ? encoder.encode(part.body) : part.body)
    chunks.push(encoder.encode('\r\n'))
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`))
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` }
}

/**
 * 一条 part 的 `Content-Disposition` 字节。
 *
 * `filename` 的值**不经过字符串编码**：`fileNameBytes` 给了就用它，否则才把
 * `fileName` 按 UTF-8 编 —— 后者就是浏览器发中文文件名的真实形状。
 */
function dispositionOf(part: PartSpec): Uint8Array {
  const head = encoder.encode(`Content-Disposition: form-data; name="${part.name}"`)
  const fileName = part.fileNameBytes
    ?? (part.fileName === undefined ? undefined : encoder.encode(part.fileName))
  if (fileName === undefined) return head
  const pieces = [head, encoder.encode('; filename="'), fileName, encoder.encode('"')]
  const total = pieces.reduce((sum, piece) => sum + piece.byteLength, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const piece of pieces) {
    out.set(piece, offset)
    offset += piece.byteLength
  }
  return out
}

function appOf(): { readonly app: HttpPlugin; readonly service: RecordingFileService } {
  const service = new RecordingFileService()
  return { app: fileHttpPlugin(service, progressServiceOf()), service }
}

/** 真进度服务 + 内存存储替身（生产用的是 `platform_cache_entry`）。 */
function progressServiceOf(): PlatformFileUploadProgressService {
  return new PlatformFileUploadProgressService(new InMemoryCacheStore())
}

/** `content/:id` 的响应（`rawResponse` 端点回的是 {@link RawRouteResponse}）。 */
async function rawResponseOf(run: Promise<unknown>): Promise<Response> {
  const payload = await run
  if (!isRawRouteResponse(payload)) {
    throw new Error(`期待原样响应，实际是：${String(payload) === '[object Object]' ? JSON.stringify(payload) : String(payload)}`)
  }
  return payload.response
}

describe('/infra/file 路由表', () => {
  test('八条端点的路径、方法与两个开关逐条对得上', () => {
    const { app } = appOf()
    const specs = app.routes.map((route) => [
      route.method,
      route.path,
      route.anonymous === true ? 'anonymous' : '',
      route.rawBody === true ? 'rawBody' : '',
      route.rawResponse === true ? 'rawResponse' : '',
    ].filter((field) => field.length > 0).join(' '))

    // 次序 = 注册次序（Kotlin `installEndpoints()` 的声明序）。写成整表，
    // 这样「多注册一条」与「少注册一条」都能立刻看见 —— 旧协议里多一条 200
    // 就是把 JVM 的 404 静默改写成了另一种语义。
    expect(specs).toEqual([
      'POST /infra/file/upload anonymous rawBody',
      'POST /infra/file/upload-with-id anonymous rawBody',
      'POST /infra/file/upload-stream-with-id anonymous rawBody',
      'POST /infra/file/upload-folder anonymous rawBody',
      // `upload-progress/stream` 必须排在 `upload-progress` 之前：照 Kotlin 的声明序。
      'GET /infra/file/upload-progress/stream rawResponse',
      'GET /infra/file/upload-progress',
      'GET /infra/file/content/:id anonymous rawResponse',
      'DELETE /infra/file/delete',
    ])
  })

  /**
   * 文档字段（`summary` / `tags`）是**接口库卡片标题**的来源。
   *
   * 缺 `summary` 时卡片回落到 `operationId`（`get_infra_file_content_id`），
   * 而缺 `tags` 时同步侧根本分不了栏 —— 两种「缺失」都不会报错，只是卡片难看。
   * 所以这条用例守的是「八条一个不漏」+「八条同一栏」。
   */
  test('八条端点都有中文 summary，且同属一个栏目', () => {
    const { app } = appOf()
    const rows = app.routes.map((route) => ({
      endpoint: `${route.method} ${route.path}`,
      summary: route.summary,
      tags: route.tags,
    }))
    expect(rows).toHaveLength(8)
    for (const row of rows) {
      // 非空、不是路径、不是 operationId 风格（下划线分隔）。
      expect(typeof row.summary).toBe('string')
      expect(row.summary!.trim().length).toBeGreaterThan(0)
      expect(row.summary!).not.toContain('/')
      expect(row.summary!).not.toContain('_')
      expect(row.tags).toEqual(['文件管理'])
    }
    // 八句**两两不同**：复制粘贴时最容易留下的就是两句一模一样，
    // 那样接口库里会出现两张标题相同的卡片，而且一眼看不出哪条是上传、哪条是删除。
    expect(new Set(rows.map((row) => row.summary)).size).toBe(8)
  })

  /**
   * `rawBody` / `rawResponse` 是**行为开关**，`summary` / `tags` 只是文档字段。
   * 两者挤在同一个 `detail` 对象里（Elysia 只有这一个自由槽），所以「加文档字段」
   * 与「丢行为开关」只差一次手误：写 `{ detail: fileDocOf(…) }` 而不是
   * `{ detail: { ...fileDocOf(…), rawResponse: true } }`，四条上传会开始套信封、
   * `content` 会回 JSON —— 而路由表用例（上面那条）恰好还是绿的，因为它读的开关
   * 来自同一份 `detail`。这条用例按**端点**逐个确认开关与文档字段并存。
   */
  test('行为开关与文档字段并存，没被 detail 覆盖掉', () => {
    const { app } = appOf()
    const byEndpoint = new Map(app.routes.map((route) => [`${route.method} ${route.path}`, route]))
    const expectations = [
      ['POST /infra/file/upload', { anonymous: true, rawBody: true }],
      ['POST /infra/file/upload-with-id', { anonymous: true, rawBody: true }],
      ['POST /infra/file/upload-stream-with-id', { anonymous: true, rawBody: true }],
      ['POST /infra/file/upload-folder', { anonymous: true, rawBody: true }],
      ['GET /infra/file/upload-progress/stream', { rawResponse: true }],
      ['GET /infra/file/upload-progress', {}],
      ['GET /infra/file/content/:id', { anonymous: true, rawResponse: true }],
      ['DELETE /infra/file/delete', {}],
    ] as const
    for (const [endpoint, flags] of expectations) {
      const route = byEndpoint.get(endpoint)
      expect(route).toBeDefined()
      for (const [key, value] of Object.entries(flags)) {
        // `RouteSpec` 是收窄过的形状（每个键可选且类型确定），用索引访问要过一层
        // `unknown` —— 直接断言成 `Record` 会被 TS2352 判成「类型不够重叠」。
        const actual = (route as unknown as Record<string, unknown>)[key]
        expect({ endpoint, key, value: actual }).toEqual({ endpoint, key, value })
      }
      expect(route!.summary?.trim().length ?? 0).toBeGreaterThan(0)
    }
  })

  test('`content/:id` 的 id 取路径第 4 段（不是 Elysia 的 `params`）', async () => {
    const { app, service } = appOf()
    service.row = fileOf('9007199254740993')
    // 处理器的 id 来自 `new URL(request.url).pathname.split('/')[4]`：`/infra/file/content/<id>`
    // 的第 4 段。所以路由这一层拿到的必须是**已去掉 `/admin-api` 前缀**的路径
    // （适配器转发的就是这种形状），否则下标会整体挪一位。
    await call(app, '/infra/file/content/9007199254740993')
    // 两次查询：一次是路由拿行（`findContent`），一次是 `readContent()` 自己再取
    // 一遍行 —— 后者是服务层的口径（`readContent(id)` 只收 id，不信任调用方手里的
    // 行是不是最新）。这里断言的是**id 与 publicOnly 都原样过去了**。
    expect(service.contentRequests).toEqual([
      { id: '9007199254740993', publicOnly: true },
      { id: '9007199254740993', publicOnly: true },
    ])
    // 尾斜杠那一条**不在这里**断言：Elysia 实测会把 `/content/1/` 匹配到 `:id`
    // （`id = "1"`），拦住它的是适配器 `pathMatches` 的段数判据（段数必须相等，
    // 末尾空段算一段）→ 404 信封（`f10.py`）。见 `backend/route.ts` 文件头第 2 条。
  })
})

describe('上传四条', () => {
  test('`/upload` 回**裸字符串** url，`/upload-with-id` 回 `{id, url}`', async () => {
    const { app, service } = appOf()
    const single = multipartOf([
      { name: 'file', fileName: 'hello.txt', contentType: 'text/plain', body: 'hello' },
      { name: 'directory', body: 'reports' },
      { name: 'keepOriginalName', body: 'true' },
    ])
    // `/upload` 声明了 `detail.anonymous: true`（JVM 上匿名可传），所以这里
    // 显式给匿名上下文：不写就得用 `call()` 的缺省主体，`creator` 会变成 1。
    const uploaded = await call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': single.contentType },
      body: single.body,
      context: {},
    })
    // Kotlin `call.respond<String>(file.url)`：`data` 是裸字符串（`f8.py`）。
    expect(uploaded).toBe('/infra/file/content/7')
    expect(await call(app, '/infra/file/upload-with-id', {
      method: 'POST',
      headers: { 'content-type': single.contentType },
      body: single.body,
      context: {},
    })).toEqual({ id: '8', url: '/infra/file/content/8' })

    const [first, second] = service.uploads
    expect(first).toEqual({
      name: 'hello.txt',
      directory: 'reports',
      contentType: 'text/plain',
      contentLength: 5,
      // 摘要按**实际字节**算，part 头里没有 Content-Length 也不影响。
      contentSha256: HELLO_SHA256,
      keepOriginalName: true,
      // 单文件端点的 `publicAccess` 恒为真（Kotlin `FileUploadInput` 的默认值）。
      publicAccess: true,
      bytes: encoder.encode('hello'),
      userId: null,
    })
    expect(second?.keepOriginalName).toBe(true)
  })

  test('匿名上下文与已登录上下文的 `creator` 来源', async () => {
    const { app, service } = appOf()
    const single = multipartOf([{ name: 'file', fileName: 'a.txt', body: 'hello' }])
    const post = (context?: Record<string, unknown>) => call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': single.contentType },
      body: single.body,
      ...(context === undefined ? {} : { context }),
    })
    await post({})
    await post({ principal: { userId: 42 } })
    // 匿名落 NULL、登录落主体编号 —— 与 `f13.py` 实测一致（匿名上传的
    // `creator` / `updater` 都是 NULL）。
    expect(service.uploads.map((upload) => upload.userId)).toEqual([null, '42'])
  })

  test('没有 `file` part 与两个 `file` part 是同一句文案', async () => {
    const { app } = appOf()
    const none = multipartOf([{ name: 'directory', body: 'x' }])
    const twice = multipartOf([
      { name: 'file', fileName: 'a.txt', body: 'a' },
      { name: 'file', fileName: 'b.txt', body: 'b' },
    ])
    for (const form of [none, twice]) {
      expect(await failureOf(call(app, '/infra/file/upload', {
        method: 'POST',
        headers: { 'content-type': form.contentType },
        body: form.body,
      }))).toEqual({
        kind: 'validation',
        status: 400,
        message: '文件附件不能为空且只能上传一个文件',
      })
    }
  })

  test('part 头按 **UTF-8** 解码：`filename="中文.txt"` 到服务手里还是中文', async () => {
    const { app, service } = appOf()
    const form = multipartOf([{ name: 'file', fileName: '中文.txt', body: 'hello' }])
    await call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': form.contentType },
      body: form.body,
    })
    // `f20.py` 实测（JVM :48096）：浏览器发的 UTF-8 字节落库就是 `中文.txt`。
    // 这里解成 latin1 的话会得到 `ä¸­æ–‡.txt` —— 那是修复前的行为。
    expect(service.uploads[0]?.name).toBe('中文.txt')
  })

  test('非法 UTF-8 的 `filename` 落一个 U+FFFD，**不回落 latin1**', async () => {
    const { app, service } = appOf()
    // latin1 的 `café.txt`（`E9` 单字节，不是合法的 UTF-8 序列）。
    const form = multipartOf([{
      name: 'file',
      fileNameBytes: Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x2e, 0x74, 0x78, 0x74]),
      body: 'hello',
    }])
    await call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': form.contentType },
      body: form.body,
    })
    // `f20.py` 同一格：JVM 落 `caf�.txt`。若有人把它改成「UTF-8 失败回落 latin1」，
    // 这里会变成 `café.txt` —— 与 JVM 的库不一致，所以这一条要红。
    expect(service.uploads[0]?.name).toBe('caf\uFFFD.txt')
    expect(service.uploads[0]?.name).toBe('caf�.txt')
  })

  test('`filename*`（RFC 5987）不解析：只发它是 400，与 `filename` 同发时用 `filename`', async () => {
    const { app, service } = appOf()
    const bodyOf = (disposition: string): { body: Uint8Array; contentType: string } => {
      const boundary = 'probe-boundary'
      const body = new Uint8Array([
        ...encoder.encode(`--${boundary}\r\n`),
        ...encoder.encode(`Content-Disposition: ${disposition}\r\n\r\n`),
        ...encoder.encode('hello'),
        ...encoder.encode(`\r\n--${boundary}--\r\n`),
      ])
      return { body, contentType: `multipart/form-data; boundary=${boundary}` }
    }
    const both = bodyOf('form-data; name="file"; filename="fallback.txt"; filename*=UTF-8\'\'%E4%B8%AD%E6%96%87.txt')
    await call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': both.contentType },
      body: both.body,
    })
    // `f20.py` 实测：Ktor 只认 `filename`，`filename*` 被忽略。
    expect(service.uploads[0]?.name).toBe('fallback.txt')

    const starOnly = bodyOf("form-data; name=\"file\"; filename*=UTF-8''%E4%B8%AD%E6%96%87.txt")
    expect(await failureOf(call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': starOnly.contentType },
      body: starOnly.body,
    }))).toEqual({
      kind: 'validation',
      status: 400,
      message: '文件附件不能为空且只能上传一个文件',
    })
    // 只发 `filename*` 的 part 不算文件 part，服务一次没被调用。
    expect(service.uploads).toHaveLength(1)
  })

  test('非 multipart 请求体', async () => {
    const { app, service } = appOf()
    expect(await failureOf(call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'file=a',
    }))).toEqual({ kind: 'validation', status: 400, message: '请求必须使用 multipart/form-data' })
    // 参数没过，服务一次都没被调用 —— 这条断言比文案更容易在重构里活下来。
    expect(service.uploads).toHaveLength(0)
  })

  test('表单字段的 `keepOriginalName` 是**严格**布尔', async () => {
    const { app, service } = appOf()
    const form = multipartOf([
      { name: 'file', fileName: 'a.txt', body: 'hello' },
      { name: 'keepOriginalName', body: 'maybe' },
    ])
    expect(await failureOf(call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': form.contentType },
      body: form.body,
    }))).toEqual({
      kind: 'validation',
      status: 400,
      message: '请求参数 keepOriginalName 必须是 true 或 false',
    })
    expect(service.uploads).toHaveLength(0)
  })

  test('没有 part 的 `Content-Type` 时把 `null` 交给服务（让服务按扩展名猜）', async () => {
    const { app, service } = appOf()
    const form = multipartOf([{ name: 'file', fileName: 'a.txt', body: 'hello' }])
    await call(app, '/infra/file/upload', {
      method: 'POST',
      headers: { 'content-type': form.contentType },
      body: form.body,
    })
    // `formData()` 在这里会给 `application/octet-stream`，把「按扩展名猜」的机会抹掉。
    expect(service.uploads[0]?.contentType).toBeNull()
  })

  test('`/upload-folder` 回的是落库的 path 数组，目录与相对路径按位置配对', async () => {
    const { app, service } = appOf()
    const form = multipartOf([
      { name: 'files', fileName: 'a.txt', body: 'a' },
      { name: 'relativePaths', body: 'dir/a.txt' },
      { name: 'files', fileName: 'b.txt', body: 'b' },
      { name: 'relativePaths', body: './sub/b.txt' },
      { name: 'directory', body: '/root/' },
    ])
    expect(await call(app, '/infra/file/upload-folder', {
      method: 'POST',
      headers: { 'content-type': form.contentType },
      body: form.body,
    })).toEqual(['root/dir/a.txt', 'root/sub/b.txt'])
    // `./` 前缀被丢掉、根目录两端的 `/` 被 trim —— 两处都见 `normalizeRelativePath()`
    // 与 `joinDirectory()`（`f9.py` 实测）。
    expect(service.uploads.map((upload) => [upload.directory, upload.name])).toEqual([
      ['root/dir', 'a.txt'],
      ['root/sub', 'b.txt'],
    ])
  })

  test('`/upload-folder` 的三条拒绝：空、数量不等、相对路径不合法', async () => {
    const { app } = appOf()
    const post = (parts: readonly PartSpec[]) => {
      const form = multipartOf(parts)
      return failureOf(call(app, '/infra/file/upload-folder', {
        method: 'POST',
        headers: { 'content-type': form.contentType },
        body: form.body,
      }))
    }
    expect(await post([{ name: 'directory', body: 'x' }])).toEqual({
      kind: 'validation', status: 400, message: 'files 不能为空',
    })
    expect(await post([
      { name: 'files', fileName: 'a.txt', body: 'a' },
    ])).toEqual({
      kind: 'validation', status: 400, message: 'files 与 relativePaths 数量不一致',
    })
    expect(await post([
      { name: 'files', fileName: 'a.txt', body: 'a' },
      { name: 'relativePaths', body: '../etc/passwd' },
    ])).toEqual({
      kind: 'validation', status: 400, message: '文件相对路径不合法',
    })
  })
})

describe('`/upload-stream-with-id` 的查询串', () => {
  /**
   * 一条参数齐全的流上传；`query` 由调用方覆盖单条。
   *
   * 第三个参数是**额外**的头（覆盖/追加），第四个是显式 `content-length`。不给就按
   * 体长发 —— 少了这个头 `B2` 整条跳过（`chunked` 形状），那是另一组用例的事。
   */
  async function streamOf(
    query: string,
    body: Uint8Array = encoder.encode('hello'),
    headers: Record<string, string> = {},
    contentLength: string | null = String(body.byteLength),
  ): Promise<{ readonly app: HttpPlugin; readonly service: RecordingFileService; readonly run: Promise<unknown> }> {
    const { app, service } = appOf()
    return {
      app,
      service,
      run: call(app, '/infra/file/upload-stream-with-id', {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          ...(contentLength === null ? {} : { 'content-length': contentLength }),
          ...headers,
        },
        body,
        query,
      }),
    }
  }

  test('成功时回 `{id, url}`，并把 `keepOriginalName` 按**宽松**布尔解析', async () => {
    const { run, service } = await streamOf('uploadId=probe-1&name=hello.txt&size=5&keepOriginalName=maybe')
    expect(await run).toEqual({ id: '7', url: '/infra/file/content/7' })
    // 查询串上的 `maybe` 是**合法**的（`f12.py`）：Ktor 的委托转换失败给 null，不抛。
    expect(service.uploads[0]?.keepOriginalName).toBe(false)
    expect(service.uploads[0]?.directory).toBeNull()
  })

  test('六个参数的缺失/空串/格式三条文案', async () => {
    // 键缺失才是「请求参数 X 不能为空」；空串继续往下走。
    expect((await streamOf('name=a&size=5')).run).rejects.toMatchObject({ message: '请求参数 uploadId 不能为空' })
    expect((await streamOf('uploadId=a&size=5')).run).rejects.toMatchObject({ message: '请求参数 name 不能为空' })
    expect((await streamOf('uploadId=a&name=b')).run).rejects.toMatchObject({ message: '请求参数 size 不能为空' })
    // `?size=` 空串 → 格式错误；`?size=0` → 内容不能为空（次序见 `validateFileContentLength()`）。
    expect((await streamOf('uploadId=a&name=b&size=')).run).rejects.toMatchObject({ message: '请求参数 size 格式错误' })
    expect((await streamOf('uploadId=a&name=b&size=abc')).run).rejects.toMatchObject({ message: '请求参数 size 格式错误' })
    expect((await streamOf('uploadId=a&name=b&size=0')).run).rejects.toMatchObject({ message: '文件内容不能为空' })
    expect((await streamOf('uploadId=a&name=b&size=2147483648')).run)
      .rejects.toMatchObject({ message: '文件大小不能超过 2147483647 字节' })
    // `?name=` 空串是**合法**的（文件名退化成 uuid，`f12.py`）—— 到不了服务层之外。
    const empty = await streamOf('uploadId=a&name=&size=5')
    expect(await empty.run).toEqual({ id: '7', url: '/infra/file/content/7' })
    expect(empty.service.uploads[0]?.name).toBe('')
  })

  test('两道大小一致性的文案各不相同', async () => {
    // 前提（Bun 1.4.2 实测）：显式给的 `content-length` 不会被 `new Request` 改写，
    // 所以可以构造「声明 9 字节、实到 5 字节」这种真实链路里的截断形状。
    //
    // ① 声明的 Content-Length 与查询串的 `size` 不符 —— 消费体之前就该拒。
    const declared = await streamOf('uploadId=a&name=b&size=4', encoder.encode('hello'), { 'content-length': '9' })
    expect(await failureOf(declared.run)).toEqual({
      kind: 'validation', status: 400, message: '文件大小与请求体长度不一致',
    })
    // ② 声明与 `size` 一致，但实到字节更少（传输被截断）。
    const actual = await streamOf('uploadId=a&name=b&size=9', encoder.encode('hello'), { 'content-length': '9' })
    expect(await failureOf(actual.run)).toEqual({
      kind: 'validation', status: 400, message: '文件大小与实际内容不一致',
    })
  })

  test('进度起一次、成一次：`fileId` 是落库后的编号', async () => {
    const { app } = appOf()
    const progress = progressServiceOf()
    const scoped = fileHttpPlugin(new RecordingFileService(), progress)
    expect(app).toBeDefined()
    await call(scoped, '/infra/file/upload-stream-with-id', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: encoder.encode('hello'),
      query: 'uploadId=probe-1&name=b.txt&size=5',
    })
    expect(await progress.get('probe-1')).toMatchObject({
      uploadId: 'probe-1',
      status: 'COMPLETED',
      totalBytes: '5',
      uploadedBytes: '5',
      percent: 100,
      fileId: '7',
      errorMessage: null,
    })
  })
})

/**
 * 十四步的**次序**本身。
 *
 * 这一组是「组合报文」的快照：每条用例都在制造**两个**同时成立的错误，断言的是
 * 「哪一个先被报出来」。单条参数的文案上面已经覆盖，这里抓的是次序 —— 次序错了
 * 上面那些用例**一条都不会红**（每个字段单独看都对）。
 *
 * 全部 68 条来自 JVM `48095` 的实测（`?size` / 体长 / `chunked` 三维度），
 * 逐条依据见 `backend/route.ts` 的 `receiveStreamUpload()` 文件头那张表。
 */
describe('`/upload-stream-with-id` 的十四步次序', () => {
  /** 跑一条流上传并回「`code|msg`」，与服务层的记录实现解耦。 */
  async function outcomeOf(
    query: string,
    options: {
      readonly body?: Uint8Array
      readonly contentLength?: string | null
    } = {},
  ): Promise<string> {
    const { app } = appOf()
    const body = options.body ?? encoder.encode('hello')
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream' }
    // `null` 表示**不发**这个头（JVM 上等价于 `transfer-encoding: chunked`：没有定长）。
    // `new Request` 不会自己补，所以这两条路径在 Bun 上是可区分的（实测）。
    if (options.contentLength !== null) {
      headers['content-length'] = options.contentLength ?? String(body.byteLength)
    }
    try {
      const payload = await call(app, '/infra/file/upload-stream-with-id', {
        method: 'POST', headers, body, query,
      }) as { readonly id?: string }
      return payload.id === undefined ? 'PLAIN' : 'OK'
    } catch (error) {
      return String((error as Error).message)
    }
  }

  test('`A1` 永远第一：`size` 缺失/格式错压住后面所有参数', async () => {
    // 六个参数全错也只报 `size`。
    expect(await outcomeOf('')).toBe('请求参数 size 不能为空')
    expect(await outcomeOf('name=a&uploadId=x&type=y&directory=z')).toBe('请求参数 size 不能为空')
    expect(await outcomeOf('size=abc&uploadId=x&uploadId=y')).toBe('请求参数 size 格式错误')
    expect(await outcomeOf('size=5&size=6')).toBe('请求参数 size 格式错误')
    expect(await outcomeOf('size=999999999999999999999')).toBe('请求参数 size 格式错误')
    expect(await outcomeOf('size=10.5')).toBe('请求参数 size 格式错误')
  })

  test('`B1a` 压住 `B2`：判的是查询串的 `size`，与体长无关', async () => {
    // 体长 10、`size=0`：不是「体长不一致」，是「内容不能为空」。
    expect(await outcomeOf('size=0')).toBe('文件内容不能为空')
    expect(await outcomeOf('size=0', { body: encoder.encode('') })).toBe('文件内容不能为空')
    // 同理 `size` 越界也压住 `B2`。
    expect(await outcomeOf('size=2147483648')).toBe('文件大小不能超过 2147483647 字节')
    expect(await outcomeOf('size=3000000000&uploadId=x&name=a')).toBe('文件大小不能超过 2147483647 字节')
    // 空体 + 越界：仍然是 `B1a` 赢（`B1b` 只判「等于 0」，越界不归它）。
    expect(await outcomeOf('size=-1', { body: encoder.encode('') })).toBe('文件内容不能为空')
  })

  test('`B2` 压住 `A2`/`A3`：`content-length` 不等时请求在这一步就断了', async () => {
    // 同一个 `uploadId` 重复键：只在体长对上时才轮到 `A2`。
    expect(await outcomeOf('size=5&uploadId=x&uploadId=y&name=a'))
      .toBe('请求参数 uploadId 格式错误')
    expect(await outcomeOf('size=7&uploadId=x&uploadId=y&name=a', { body: encoder.encode('hello') }))
      .toBe('文件大小与请求体长度不一致')
    // `A3` 的重复键同样被 `B2` 压住。
    expect(await outcomeOf('size=7&uploadId=x&name=a&name=b', { body: encoder.encode('hello') }))
      .toBe('文件大小与请求体长度不一致')
    // `B3`（`uploadId` 空串）也被压住。
    expect(await outcomeOf('size=7&uploadId=&name=a', { body: encoder.encode('hello') }))
      .toBe('文件大小与请求体长度不一致')
    // 但体长对上时 `B3` 反而**早于** `A3`：`uploadId` 空串报服务层文案，不看 `name`。
    expect(await outcomeOf('size=5&uploadId=&name=a')).toBe('uploadId 不能为空')
    expect(await outcomeOf('size=5&uploadId=&name=a&name=b')).toBe('uploadId 不能为空')
    // `A2` 也早于 `A3`：`uploadId` 重复键 + `name` 全缺，报的是 `uploadId`。
    // （把 `name` 的读取提到 `uploadId` 之前，这一条会变成 `请求参数 name 不能为空`。）
    expect(await outcomeOf('size=5&uploadId=x&uploadId=y')).toBe('请求参数 uploadId 格式错误')
    expect(await outcomeOf('size=5')).toBe('请求参数 uploadId 不能为空')
  })

  test('`B2` 在没有 `content-length` 时整条跳过（`chunked` 那条路）', async () => {
    // 同一句 query：有定长 → `B2` 报；无定长 → 落到 `A2`。
    expect(await outcomeOf('size=5&uploadId=x&uploadId=y&name=a'))
      .toBe('请求参数 uploadId 格式错误')
    expect(await outcomeOf('size=5&uploadId=x&uploadId=y&name=a', { contentLength: null }))
      .toBe('请求参数 uploadId 格式错误')
    // `size` 与实到不等、又没定长头：跳过 `B2`，报 `B4`。
    expect(await outcomeOf('size=10&uploadId=x&name=a', { contentLength: null }))
      .toBe('文件大小与实际内容不一致')
    // 有定长但要求 5、实到 5：两边都过。
    expect(await outcomeOf('size=5&uploadId=x&name=a')).toBe('OK')
  })

  test('`A3` 压住 `A4`，`A4` 压住 `B1b`（空体的那条特例）', async () => {
    expect(await outcomeOf('size=5&uploadId=x&name=a&name=b&type=x&type=y'))
      .toBe('请求参数 name 格式错误')
    // 空体 + `type` 重复键：`A4` 赢 `B1b` —— 这是整个次序里最反直觉的一条。
    expect(await outcomeOf('size=1&uploadId=x&name=a&type=x&type=y', { body: encoder.encode('') }))
      .toBe('请求参数 type 格式错误')
    // 但 `A3` 仍然压住 `B1b`（空体也一样）。
    expect(await outcomeOf('size=1&uploadId=x&name=a&name=b', { body: encoder.encode('') }))
      .toBe('请求参数 name 格式错误')
    // 空体本身：`B1b` 的文案。
    expect(await outcomeOf('size=5&uploadId=x&name=a', { body: encoder.encode('') }))
      .toBe('文件内容不能为空')
  })

  test('`B4` 夹在 `A4` 与 `A5`/`A6` 之间', async () => {
    const five = encoder.encode('hello')
    const seven = encoder.encode('1234567')
    // 体长对不上 → `B4` 赢 `A5`/`A6`。
    expect(await outcomeOf('size=10&uploadId=x&name=a&directory=d&directory=e', { contentLength: null }))
      .toBe('文件大小与实际内容不一致')
    expect(await outcomeOf('size=10&uploadId=x&name=a&keepOriginalName=1&keepOriginalName=2', { contentLength: null }))
      .toBe('文件大小与实际内容不一致')
    // 体长对上 → `A5`/`A6` 赢（`B4` 已经过了）。
    expect(await outcomeOf('size=7&uploadId=x&name=a&directory=d&directory=e', { body: seven, contentLength: null }))
      .toBe('请求参数 directory 格式错误')
    expect(await outcomeOf('size=7&uploadId=x&name=a&keepOriginalName=1&keepOriginalName=2', { body: seven, contentLength: null }))
      .toBe('请求参数 keepOriginalName 格式错误')
    // `A4` 压住 `B4`。
    expect(await outcomeOf('size=10&uploadId=x&name=a&type=x&type=y', { body: five, contentLength: null }))
      .toBe('请求参数 type 格式错误')
  })

  test('`A5` 压住 `A6`：`directory` 排在 `keepOriginalName` 之前', async () => {
    expect(await outcomeOf('size=5&uploadId=x&name=a&directory=d&directory=e&keepOriginalName=1&keepOriginalName=2'))
      .toBe('请求参数 directory 格式错误')
    // `A4` 压住 `A5`。
    expect(await outcomeOf('size=5&uploadId=x&name=a&type=x&type=y&directory=d&directory=e'))
      .toBe('请求参数 type 格式错误')
  })

  test('空串与缺失的两种语义：`name=` 合法、`uploadId=` 不合法', async () => {
    // `A3` 的「必填」只要求**键出现**：空串交给下游退化成 uuid。
    expect(await outcomeOf('size=5&uploadId=x&name=')).toBe('OK')
    // `B3` 却把空串当非法（去空白后为空）—— 两条判据故意不同。
    expect(await outcomeOf('size=5&uploadId=&name=')).toBe('uploadId 不能为空')
    // 纯空白也算空。
    expect(await outcomeOf('size=5&uploadId=%20&name=a')).toBe('uploadId 不能为空')
    expect(await outcomeOf('size=5&uploadId=x&name=%20')).toBe('OK')
  })
})

/**
 * 失败路径写进进度记录的东西。
 *
 * JVM 每抛一次都写 `status=FAILED` + `errorMessage`，**从 `A3` 起**才写
 * （`A1`/`B1a`/`B2`/`A2`/`B3` 在 `progress.start()` 之前，查回来是 `WAITING`）。
 * 不写会让前端轮询永远停在 `WAITING`，把「400 参数错」显示成「正在上传」。
 */
describe('`/upload-stream-with-id` 失败时写进度', () => {
  /**
   * 跑一条流上传，回 `[响应文案, 进度快照]`。
   *
   * `contentLength` **默认**按体长显式发：少了这个头 `B2` 整条跳过，报的会变成
   * `B4`（这是 `chunked` 那条路，上面「自变量」那组用例专测它）。`null` 表示
   * 故意不发，用来构造 `chunked` 形状。
   */
  async function probeOf(
    query: string,
    body: Uint8Array = encoder.encode('hello'),
    headers: Record<string, string> = {},
    contentLength: string | null = String(body.byteLength),
  ): Promise<readonly [string, unknown]> {
    const progress = progressServiceOf()
    const app = fileHttpPlugin(new RecordingFileService(), progress)
    const uploadId = new URLSearchParams(query).get('uploadId') ?? ''
    let outcome = 'OK'
    try {
      await call(app, '/infra/file/upload-stream-with-id', {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          ...(contentLength === null ? {} : { 'content-length': contentLength }),
          ...headers,
        },
        body,
        query,
      })
    } catch (error) {
      outcome = String((error as Error).message)
    }
    // `uploadId` 为空时这条查不回来（`requireUploadId` 自己抛），用 `WAITING` 代替断言。
    if (uploadId.trim().length === 0) return [outcome, null]
    return [outcome, await progress.get(uploadId)]
  }

  test('`B1a`/`B2`/`B3` 的失败**不**写进度（查到 `WAITING`）', async () => {
    expect(await probeOf('size=0&uploadId=p1&name=a')).toEqual([
      '文件内容不能为空',
      expect.objectContaining({ status: 'WAITING', uploadedBytes: '0', totalBytes: '0' }),
    ])
    expect(await probeOf('size=7&uploadId=p2&name=a')).toEqual([
      '文件大小与请求体长度不一致',
      expect.objectContaining({ status: 'WAITING', uploadedBytes: '0', totalBytes: '0' }),
    ])
    // `A2`（`uploadId` 重复键）与 `B3`（`uploadId` 空串）同样不写：也在 `start()` 之前。
    expect(await probeOf('size=5&uploadId=x&uploadId=y&name=a')).toEqual([
      '请求参数 uploadId 格式错误',
      expect.objectContaining({ status: 'WAITING', uploadedBytes: '0', totalBytes: '0' }),
    ])
    expect(await probeOf('size=5&uploadId=&name=a')).toEqual([
      'uploadId 不能为空',
      // `uploadId` 空串时 `progress.get()` 自己也抛，这里用 `null` 占位。
      null,
    ])
  })

  test('`A3`/`A4` 写 **Kotlin 英文原文**，`uploadedBytes` 是 `0`', async () => {
    // 这两句是 Ktor 的 `e.message`，不是中文响应文案 —— 进度里存的是它。
    expect(await probeOf('size=5&uploadId=p3')).toEqual([
      '请求参数 name 不能为空',
      expect.objectContaining({
        status: 'FAILED',
        errorMessage: 'Request parameter name is missing',
        uploadedBytes: '0',
        totalBytes: '5',
      }),
    ])
    expect(await probeOf('size=5&uploadId=p4&name=a&name=b')).toEqual([
      '请求参数 name 格式错误',
      expect.objectContaining({
        status: 'FAILED',
        errorMessage: "Request parameter name couldn't be parsed/converted to String",
        uploadedBytes: '0',
        totalBytes: '5',
      }),
    ])
    expect(await probeOf('size=5&uploadId=p5&name=a&type=x&type=y')).toEqual([
      '请求参数 type 格式错误',
      expect.objectContaining({
        status: 'FAILED',
        errorMessage: "Request parameter type couldn't be parsed/converted to String",
        uploadedBytes: '0',
        totalBytes: '5',
      }),
    ])
  })

  test('`A6` 的原文是 `to Boolean`，不是 `to String`', async () => {
    expect(await probeOf('size=5&uploadId=p6&name=a&keepOriginalName=1&keepOriginalName=2')).toEqual([
      '请求参数 keepOriginalName 格式错误',
      expect.objectContaining({
        status: 'FAILED',
        errorMessage: "Request parameter keepOriginalName couldn't be parsed/converted to Boolean",
        uploadedBytes: '5',
        totalBytes: '5',
      }),
    ])
  })

  test('`A5`/`B1b`/`B4` 写中文文案，`uploadedBytes` 按实到夹到 `size`', async () => {
    expect(await probeOf('size=5&uploadId=p7&name=a&directory=d&directory=e')).toEqual([
      '请求参数 directory 格式错误',
      expect.objectContaining({
        status: 'FAILED',
        errorMessage: "Request parameter directory couldn't be parsed/converted to String",
        uploadedBytes: '5',
        totalBytes: '5',
      }),
    ])
    expect(await probeOf('size=5&uploadId=p8&name=a', encoder.encode(''), {}, '0')).toEqual([
      '文件内容不能为空',
      expect.objectContaining({
        status: 'FAILED', errorMessage: '文件内容不能为空', uploadedBytes: '0', totalBytes: '5',
      }),
    ])
    // 实到 5、要求 3，且**不发** `content-length` 让 `B2` 跳过，才能落到 `B4`：
    // `uploadedBytes` 夹到 `3`（JVM 的 `report()` 夹 `[0, totalBytes]`）。
    expect(await probeOf('size=3&uploadId=p9&name=a', encoder.encode('hello'), {}, null)).toEqual([
      '文件大小与实际内容不一致',
      expect.objectContaining({
        status: 'FAILED', errorMessage: '文件大小与实际内容不一致', uploadedBytes: '3', totalBytes: '3',
      }),
    ])
  })

  test('成功路径照旧：起一次、成一次', async () => {
    expect(await probeOf('size=5&uploadId=p10&name=a')).toEqual([
      'OK',
      expect.objectContaining({
        status: 'COMPLETED', uploadedBytes: '5', totalBytes: '5', percent: 100,
        fileId: '7', errorMessage: null,
      }),
    ])
  })
})

describe('`/upload-progress` 与 SSE', () => {
  test('从没开始过的上传是 `WAITING`，三个 Long 字段是字符串', async () => {
    const { app } = appOf()
    const payload = await call(app, '/infra/file/upload-progress', { query: 'uploadId=probe-1' }) as Record<string, unknown>
    expect(payload).toMatchObject({
      uploadId: 'probe-1',
      status: 'WAITING',
      totalBytes: '0',
      uploadedBytes: '0',
      percent: 0,
      fileId: null,
      errorMessage: null,
    })
    // `updateTime` 是 `Instant.now().toEpochMilli()`，只断言它被写成了字符串。
    expect(typeof payload.updateTime).toBe('string')
  })

  test('空串与重复键的两句文案', async () => {
    const { app } = appOf()
    // 空串的文案是**服务层**的（没有 `请求参数` 前缀），`f12.py` 实测。
    expect(await failureOf(call(app, '/infra/file/upload-progress', { query: 'uploadId=' })))
      .toEqual({ kind: 'validation', status: 400, message: 'uploadId 不能为空' })
    expect(await failureOf(call(app, '/infra/file/upload-progress', { query: 'uploadId=a&uploadId=b' })))
      .toEqual({ kind: 'validation', status: 400, message: '请求参数 uploadId 格式错误' })
  })

  test('SSE 先推一条 `progress` 事件，取消即停掉定时器', async () => {
    const progress = progressServiceOf()
    const app = fileHttpPlugin(new RecordingFileService(), progress)
    await progress.start('sse-1', 20)
    await progress.report('sse-1', 20, 5)
    const response = await rawResponseOf(call(app, '/infra/file/upload-progress/stream', { query: 'uploadId=sse-1' }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=UTF-8')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const reader = response.body?.getReader()
    if (reader === undefined) {
      throw new Error('SSE 响应没有正文')
    }
    const first = await reader.read()
    const text = new TextDecoder().decode(first.value)
    expect(text.startsWith('event: progress\ndata: ')).toBe(true)
    expect(text.endsWith('\n\n')).toBe(true)
    expect(JSON.parse(text.slice('event: progress\ndata: '.length, -2))).toMatchObject({
      uploadId: 'sse-1',
      status: 'UPLOADING',
      totalBytes: '20',
      uploadedBytes: '5',
      percent: 25,
    })
    await reader.cancel()
  })

  test('首帧就是终态：发完一帧就关流，且**不装**定时器', async () => {
    const progress = progressServiceOf()
    const app = fileHttpPlugin(new RecordingFileService(), progress)
    await progress.start('sse-done', 4)
    await progress.complete('sse-done', 4, 'file-1')
    const response = await rawResponseOf(
      call(app, '/infra/file/upload-progress/stream', { query: 'uploadId=sse-done' }),
    )
    // 终态的第一帧发完就 `close()`，所以 `text()` 会返回而不是挂着。
    const text = await response.text()
    expect(text.startsWith('event: progress\ndata: ')).toBe(true)
    expect(JSON.parse(text.slice('event: progress\ndata: '.length, -2))).toMatchObject({
      uploadId: 'sse-done',
      status: 'COMPLETED',
      percent: 100,
    })
    // 等过三个 tick。修复前这条用例会**整体**失败：`start()` 里的第一帧是同步跑的，
    // 它在 `timer` 还没赋值时就 `close()` 了流，于是 `timer = setInterval(...)` 照样装上，
    // 250 ms 后对已关闭的 controller `close()` → `Invalid state: Controller is already closed`，
    // 而 Bun 把定时器里的未捕获异常算在测试进程头上（不在任何一个用例的调用栈里）。
    await new Promise((resolve) => setTimeout(resolve, 800))
  })
})

describe('`/content/:id` 的条件请求与 Range', () => {
  /**
   * 20 字节文件的时间基（与 `storedFileResponse()` 同一份推导，独立写一遍）。
   *
   * ⚠️ 用 `Date.UTC`，**不是** `new Date(y, m, d, …)`：`CONTENT_TIME` 是**UTC 墙钟**
   * （写侧 `nowUtcText` 的口径，与 JVM 容器 `Etc/UTC` 一致），Kotlin 那行
   * `LocalDateTime.atZone(systemDefault()).toInstant().toEpochMilli()` 在 UTC 容器上
   * 等价于按 UTC 解释。用本地构造器会让这组用例只在 UTC 机器上绿。
   */
  const MODIFIED_MILLIS = Date.UTC(2026, 10, 24, 22, 49, 52)
  const ETAG = `"file-7-20-${MODIFIED_MILLIS}"`
  const LAST_MODIFIED = new Date(MODIFIED_MILLIS).toUTCString()

  async function contentOf(
    headers: Record<string, string> = {},
    originalMethod?: string,
    row?: StoredFileView,
  ) {
    const { app, service } = appOf()
    service.row = row ?? fileOf('7')
    const response = await rawResponseOf(call(app, '/infra/file/content/7', {
      headers,
      ...(originalMethod === undefined ? {} : { originalMethod }),
    }))
    return { response, service }
  }

  test('200 的整套头（含 `nosniff` 与 `attachment`）', async () => {
    const { response } = await contentOf()
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(CONTENT_BYTES)
    expect(response.headers.get('etag')).toBe(ETAG)
    expect(response.headers.get('last-modified')).toBe(LAST_MODIFIED)
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(response.headers.get('content-length')).toBe('20')
    expect(response.headers.get('content-type')).toBe('text/plain')
    // `nosniff` 不能省：`attachment` 挡不住「浏览器直接打开这条 URL」。
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename=cond.bin')
  })

  test('`public_access=false` 带令牌也拿不到（`1001003001`）', async () => {
    const { app } = appOf()
    const context = { principal: { userId: 1 } }
    const payload = call(app, '/infra/file/content/7', { context })
    expect(await businessFailureOf(payload)).toEqual({ code: FILE_NOT_EXISTS, message: '文件不存在' })
  })

  test('id 不存在是业务码，不是 404 信封', async () => {
    const { app } = appOf()
    expect(await businessFailureOf(call(app, '/infra/file/content/99'))).toEqual({
      code: FILE_NOT_EXISTS, message: '文件不存在',
    })
  })

  test('304 的头集是实测的子集：没有 `Content-Type` 与 `Accept-Ranges`', async () => {
    const { response } = await contentOf({ 'if-none-match': ETAG })
    expect(response.status).toBe(304)
    expect(await response.text()).toBe('')
    expect(response.headers.get('etag')).toBe(ETAG)
    expect(response.headers.get('last-modified')).toBe(LAST_MODIFIED)
    expect(response.headers.get('content-disposition')).toBe('attachment; filename=cond.bin')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-type')).toBeNull()
    expect(response.headers.get('accept-ranges')).toBeNull()
  })

  test('`If-None-Match` 是弱比较，`*` 不特判', async () => {
    expect((await contentOf({ 'if-none-match': `W/${ETAG}` })).response.status).toBe(304)
    // Ktor 在 `*` 上回 200 —— 迁移判据是「同请求同结果」，不按 RFC 修。
    expect((await contentOf({ 'if-none-match': '*' })).response.status).toBe(200)
  })

  test('`If-Modified-Since` 相等即 304，解析失败当没给', async () => {
    expect((await contentOf({ 'if-modified-since': LAST_MODIFIED })).response.status).toBe(304)
    expect((await contentOf({ 'if-modified-since': 'garbage' })).response.status).toBe(200)
    expect((await contentOf({ 'if-modified-since': new Date(MODIFIED_MILLIS - 60_000).toUTCString() })).response.status)
      .toBe(200)
  })

  test('两个条件头是 **OR**（不是 RFC 的「ETag 优先」）', async () => {
    const response = (await contentOf({
      'if-none-match': '"file-7-20-0"',
      'if-modified-since': LAST_MODIFIED,
    })).response
    expect(response.status).toBe(304)
  })

  test('单段 Range：闭区间、后缀、尾部夹取', async () => {
    const first = (await contentOf({ range: 'bytes=0-4' })).response
    expect(first.status).toBe(206)
    expect(first.headers.get('content-range')).toBe('bytes 0-4/20')
    expect(first.headers.get('content-length')).toBe('5')
    expect(new TextDecoder().decode(await first.arrayBuffer())).toBe('01234')

    const suffix = (await contentOf({ range: 'bytes=-4' })).response
    expect(suffix.headers.get('content-range')).toBe('bytes 16-19/20')

    // 越界但不越界的另一端：尾部夹到最后一字节。
    const clamped = (await contentOf({ range: 'bytes=0-9999' })).response
    expect(clamped.status).toBe(206)
    expect(clamped.headers.get('content-range')).toBe('bytes 0-19/20')
  })

  test('416 只有 `Content-Range` 与 `Content-Length: 0`', async () => {
    const response = (await contentOf({ range: 'bytes=99999-' })).response
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */20')
    expect(response.headers.get('content-length')).toBe('0')
    // 416 的头集里**没有** ETag / Last-Modified / Accept-Ranges（`f15.py`）。
    expect(response.headers.get('etag')).toBeNull()
    expect(response.headers.get('last-modified')).toBeNull()
    expect(response.headers.get('accept-ranges')).toBeNull()
  })

  test('坏语法 Range 是 200 全量，不是 416', async () => {
    for (const range of ['bytes=abc', 'bytes=5-2', 'bytes= 0-4', 'BYTES=0-4']) {
      const response = (await contentOf({ range })).response
      expect(response.status).toBe(200)
      expect(response.headers.get('content-range')).toBeNull()
    }
  })

  test('路由用 `findContentDetail`：毫秒精度的时间基一路传到响应头', async () => {
    // 服务层与响应层各自的用例都绿，也可能「路由压根没接上」—— 这一条钉住接线：
    // 只要路由改回 `findContent()`，`ETag` 就会退回截到秒的值。
    const { app, service } = appOf()
    service.row = fileOf('7', {
      createTime: '2026-11-05 17:05:36',
      updateTime: '2026-11-05 17:05:36',
    })
    const millis = Date.UTC(2026, 10, 5, 17, 5, 36, 562)
    service.modifiedTimeText = '2026-11-05 17:05:36.562593'
    const response = await rawResponseOf(call(app, '/infra/file/content/7', {}))
    expect(service.detailTimeRequests).toEqual(['7'])
    expect(response.headers.get('etag')).toBe(`"file-7-20-${millis}"`)
    expect(response.headers.get('last-modified')).toBe(new Date(millis).toUTCString())
  })

  test('ETag 的时间基保留毫秒：`modifiedTimeText` 覆盖被截到秒的视图', async () => {
    // `infra_file.update_time` 在真库上带微秒（JVM 写的是 `…36.562593`），而协议视图
    // 里的 `updateTime` 按 Jackson 口径截到秒。Kotlin 的 `entityTag()` 用的是内存里
    // 那个 `LocalDateTime`，`toEpochMilli()` 保留到毫秒 —— 所以这一格必须能分开。
    const millis = Date.UTC(2026, 10, 5, 17, 5, 36, 562)
    const headersOf = (modifiedTimeText: string) => {
      const service = new RecordingFileService()
      service.row = fileOf('7', {
        createTime: '2026-11-05 17:05:36',
        updateTime: '2026-11-05 17:05:36',
      })
      return storedFileResponse({
        service,
        file: service.row,
        modifiedTimeText,
        publicOnly: true,
        request: new Request('http://x/infra/file/content/7'),
      })
    }

    const withFraction = await headersOf('2026-11-05 17:05:36.562593')
    expect(withFraction.headers.get('etag')).toBe(`"file-7-20-${millis}"`)
    expect(withFraction.headers.get('last-modified')).toBe(new Date(millis).toUTCString())

    // 不给 `modifiedTimeText` 时回落到视图（截到秒）—— 这就是缺陷 11 的第二面，
    // 用它钉住「毫秒精度必须由调用方显式交给响应层」。
    const without = await headersOf('2026-11-05 17:05:36')
    expect(without.headers.get('etag')).toBe(`"file-7-20-${Date.UTC(2026, 10, 5, 17, 5, 36, 0)}"`)
  })

  test('多段：`multipart/byteranges` 逐段带 `Content-Range`，段里没有 `Content-Length`', async () => {
    const response = (await contentOf({ range: 'bytes=0-4,10-14' })).response
    expect(response.status).toBe(206)
    const contentType = response.headers.get('content-type') ?? ''
    // 边界串是 `ktor-boundary-` + 32 位十六进制（前缀照抄 Ktor）。
    const boundary = /^multipart\/byteranges; boundary=(ktor-boundary-[0-9a-f]{32})$/.exec(contentType)?.[1]
    expect(typeof boundary).toBe('string')
    const body = new TextDecoder().decode(await response.arrayBuffer())
    expect(body).toBe(
      `--${boundary}\r\nContent-Type: text/plain\r\nContent-Range: bytes 0-4/20\r\n\r\n01234\r\n`
      + `--${boundary}\r\nContent-Type: text/plain\r\nContent-Range: bytes 10-14/20\r\n\r\nabcde\r\n`
      + `--${boundary}--\r\n`,
    )
    expect(response.headers.get('content-length')).toBe(String(body.length))
  })

  test('多段里不满足的段被丢掉，只剩一段就退回单段 206', async () => {
    const response = (await contentOf({ range: 'bytes=0-4,99999-' })).response
    expect(response.status).toBe(206)
    expect(response.headers.get('content-type')).toBe('text/plain')
    expect(response.headers.get('content-range')).toBe('bytes 0-4/20')
  })

  test('HEAD + 有效 Range 是 **200** 但仍带段头；HEAD + 越界是 416', async () => {
    // 适配器把 HEAD 重派成 GET，原始方法只活在 `originalMethod` 这一位上 ——
    // 不给它，这条请求在实现眼里就是 GET（206）。`f18.py` 实测 HEAD 是 200。
    const ranged = (await contentOf({ range: 'bytes=0-4' }, 'HEAD')).response
    expect(ranged.status).toBe(200)
    expect(ranged.headers.get('content-range')).toBe('bytes 0-4/20')
    expect(ranged.headers.get('content-length')).toBe('5')
    expect(await ranged.text()).toBe('')

    expect((await contentOf({ range: 'bytes=99999-' }, 'HEAD')).response.status).toBe(416)
  })

  test('条件判定先于 Range', async () => {
    const response = (await contentOf({ range: 'bytes=0-4', 'if-none-match': ETAG })).response
    expect(response.status).toBe(304)
  })
})

describe('`/delete`', () => {
  test('回 `true`，并把字符串化的 id 交给服务', async () => {
    const { app, service } = appOf()
    expect(await call(app, '/infra/file/delete', { method: 'DELETE', query: 'id=9007199254740993' })).toBe(true)
    // 19 位编号过 `number` 会丢精度，服务层收的必须是字符串（`legacyIdentifier()`）。
    expect(service.deleted).toEqual(['9007199254740993'])
  })

  test('缺失与非法 id 的两句文案', async () => {
    const { app } = appOf()
    expect(await failureOf(call(app, '/infra/file/delete', { method: 'DELETE' })))
      .toEqual({ kind: 'validation', status: 400, message: '请求参数 id 不能为空' })
    expect(await failureOf(call(app, '/infra/file/delete', { method: 'DELETE', query: 'id=' })))
      .toEqual({ kind: 'validation', status: 400, message: '请求参数 id 格式错误' })
  })
})
