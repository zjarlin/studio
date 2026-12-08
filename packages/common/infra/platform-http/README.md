# @zjarlin/platform-http

REST 路由层：迁移期功能包写 `defineRouteApp(...)`，新传输写 `createRoutePlugin(...)` 返回的
Elysia 原生插件。旧宿主把 `RouteApp` 合到一条请求链上（信封、鉴权、404/405 判定、CORS 都在
上层适配器里）；新宿主可以直接用 `new Elysia().use(plugin)` 组合。同一个实例既能挂
`Bun.serve`，也能被契约测试当内存处理器直接调 —— 没有第二套协议，也没有第二份业务实现。

本包只管**路由装配与分发**。它 2026-12-07 之前还兼职两份工作，现在各自独立成包：

```
platform-http-contract   ← 零依赖：租户头名、信封成功码、platformError、HttpContext、原样返回标记
platform-wire            ← 只依赖 json-kit：Ktor URL 解码、RFC 7578 multipart、JSON 数字保真
platform-http            ← contract + wire + elysia + aspectt：defineRouteApp、鉴权切面、访问日志、OpenAPI 投影
```

判据是「进来之前先问它认不认识路由」：认识 `Request` / Elysia 实例 / 处理器 → 留在本包；
只认识字节与字符串 → `platform-wire`；只认识「一次调用的身份」与「错误语义」 →
`platform-http-contract`。浏览器侧（`ui-kit` 的 axios 策略、`@zjarlin/http`）只登记
`platform-http-contract`，于是「取两个头名却把 Elysia 拉进前端产物」这条边在依赖图上消失。

### `shared/index.ts` 是迁移期转发壳，不是第三个半边

`@zjarlin/platform-http/shared` 现在**只做转发**：身份与错误语义转给
`platform-http-contract/shared`，编解码转给 `platform-wire/backend`（数字保真那部分其实是
`json-kit` 的实现）。它存在的原因只有一个 —— 拆包当天还有并行改动在写这些 import 路径。

- 新代码**不要**从这里取符号：那会把「只要一个 `platformError`」重新绑回带 `elysia` 的包。
- 浏览器侧**不登记**这条路径（`ui/tsconfig.json` / `ui/vite.config.ts` 只有
  `platform-http-contract`），所以它误进前端时会直接是「解析不到模块」。
- 删除条件：`grep -rn '@zjarlin/platform-http/shared' studio ui backend-ts` 只剩
  `shared/index.ts` 自己时，删文件 + 摘掉 `package.json` 的 `exports['./shared']` 与
  `files` 里的 `shared`，同时删 `studio/tsconfig.json`、`studio/scripts/feature-package-check/aliases.mjs`
  的两条精确条目。

## 文件分工

| 文件 | 内容 |
| --- | --- |
| `backend/route-app.ts` | `defineRouteApp` / `RouteApp` / `RouteSpec` / `RouteMeta` / `ApiController` / `routeAppsOf`，以及请求体、平台错误、客户端地址这些通道 |
| `backend/route-plugin.ts` | `ElysiaPlugin` / `createRoutePlugin` / `RoutePluginApp`：官方 `.use()` 插件工厂，保留 `~Routes` 并复用鉴权、日志与请求上下文 |
| `backend/app.ts` | `ApiApp` / `createApiApp`：用 variadic `.use()` 把插件元组组合成单个对外 App，保留全部 `~Routes` |
| `backend/openapi.ts` | 路由表 → OpenAPI 3.1 文档的**纯函数**（`openApiDocumentOf` / `openApiTextOf`） |
| `backend/route-log.ts` | 访问日志的三条钩子 + 进程级出口（`installRouteLog` / `installRequestLog`） |
| `backend/log-redaction.ts` | 脱敏纯函数（`redact` / `summarizeBody` / `loggedHeaders`），日志里任何字段都过它 |
| `backend/request-facts.ts` | 挂在 `Request` 上的平台事实（原始方法、套接字对端），`route-app` 与 `route-log` 共用 |
| `backend/aspects.ts` | `AspectElysia` / `installRouteAspects` / `withCallFrame`：把 `@zjarlin/aspectt` 接到 `defineRouteApp` 上（注册 handler 时织一层，分发时建流程上下文） |
| `backend/route-auth.ts` | 鉴权切面的**唯一**实现（`installRouteAuthAspect` 幂等 / `ROUTE_AUTH_MESSAGE` / `requireCurrentPrincipal` / `currentVisitTenantId` / `currentUserId`） |

## Elysia 官方插件入口（迁移期）

新功能包不需要再经过 `RouteApp` 分发：

```ts
import { Elysia } from 'elysia'
import { createRoutePlugin } from '@zjarlin/platform-http/backend'

export const pointPlugin = createRoutePlugin(
  { name: 'point', prefix: '/point' },
  (app) => app.get('/list', ({ context }) => service.list(context)),
)

const host = new Elysia().use(pointPlugin)
```

`createRoutePlugin` 每次调用创建独立实例，不提供共享单例；返回值保留 `configure` 的链式类型，
因此宿主组合后的 `~Routes` 仍能供 Eden 推导。处理器里的 `context` 来自宿主鉴权后挂在
`Request` 上的 `HttpContext`，缺失时是匿名上下文，非匿名路由仍由同一鉴权切面返回 401。

## 单 App 组合（迁移期）

```ts
import { createApiApp } from '@zjarlin/platform-http/backend'

const app = createApiApp(
  { name: 'management-api' },
  [tunnelPlugin(service), pointPlugin],
)
```

`createApiApp` 使用 Elysia 1.4 的 variadic `.use()`，把插件元组的 `~Routes` 合并到同一个
`ApiApp<Plugins>`。返回值可以直接 `Bun.serve({ fetch: app.fetch })` 托管，也可以交给 Eden
推导路径、方法、参数与返回类型。不要把插件装进普通数组后用运行时 `for` 循环逐个
`.use()`，那仍然能挂上路由，但返回类型会退化成基础 `Elysia`，`~Routes` 归零。

## 鉴权：一条切面，不是 150 行

`defineRouteApp` 建路由时**自动**装上「非匿名路由必须有主体」这条切面
（`installRouteAuthAspect()`，按 id 幂等），所以：

- 处理器里**不再**写 `requirePrincipalOf(context)`。本仓曾累积 150 处手写校验，
  它们已经全部删除 —— 漏写一条不报错，只是那条端点静默变成匿名可访问。
- 匿名的唯一开口是 `{ detail: { anonymous: true } }`（`undefined` 也拦，方向在安全的那侧）。
- 401 在**进处理器之前**抛，文案固定 `未登录或令牌已失效`（旧协议原文），
  所以「鉴权先于读请求体」不再是靠人守的次序：匿名 + 坏 JSON 得到 401 而不是 400。
- 服务层要身份时**现取**：`requireCurrentPrincipal()` / `currentVisitTenantId()` /
  `currentUserId()`，值来自本次分发的流程上下文（`AsyncLocalStorage`），并发不串号。
  不在任何调用里时分别抛 401 / 回 `null` —— 定时任务不会被当成匿名用户。

`requirePrincipalOf(context)` 仍然导出：它是「手工判一次」的底层工具，契约用例与
少数需要显式入参的场景还在用，但它不该再出现在功能包的路由处理器里。

单测直接调服务时要自己建帧（HTTP 分发入口会建）：

```ts
import { runInCall } from '@zjarlin/platform-http/backend'

await runInCall({ context, label: 'case' }, () => service.authorize())
```

## 路由表由实现反查

`defineRouteApp(routeKey, configure, reserved?)` 返回的 `RouteApp.routes` 是**从
Elysia 的注册结果反查**出来的，不是另写一份声明表：

```ts
const app = defineRouteApp('/system/area', (elysia) => elysia
  .get('/tree', () => [], {
    query: t.Object({ keyword: t.Optional(t.String()) }),
    detail: { summary: '区域树', tags: ['组态'], anonymous: true },
  }))
// app.routes === [{ method: 'GET', path: '/system/area/tree', anonymous: true,
//                   summary: '区域树', tags: ['组态'],
//                   input: { query: { type: 'object', properties: { keyword: { type: 'string' } } } } }]
```

于是「声明了没实现」/「实现了忘了声明」这一类缺陷结构上不存在。

### 文档元数据写在 `detail` 上

`detail` 是 Elysia 唯一的自由元数据槽（`app.routes[i].hooks.detail` 原样保留），
所以 `summary` / `description` / `tags` / `deprecated` / `internal` 直接写在注册那一行：

```ts
.post('/create', handler, {
  body: t.Object({ name: t.String() }),
  detail: { summary: '新建区域', description: '父节点必须是同租户的目录', deprecated: false },
})
```

写在注册行而不是另建一张端点声明表，是因为后者一定会漂移：改路径时说明留在旧表里，
而那种漂移不会有任何报错。

**每个键只在有值时出现**。多份用例对 `routes` 做逐字断言（`route-app.test.ts` 与
`system-post` / `system-area` / `system-auth` 的路由表用例），塞一个 `summary: undefined`
进去会让它们全部变红，而报错看起来像「路由表变了」。

### `input` 来自 Elysia，不从 `detail` 抄

功能包已经用 TypeBox 声明了校验（`{ query: t.Object({ pageNo: t.Number() }) }`），
Elysia 在注册那一刻把它翻成了 JSON Schema。再抄一份到 `detail` 里等于两个真源，
而校验与文档必然漂移。所以 `RouteSpec.input` 只从 `hooks.params` / `hooks.query` /
`hooks.body` / `hooks.headers` 读，且**只收对象形状**：`body: t.String()` 这类裸标量
收不进来（OpenAPI 的 `requestBody` 要一个 media type 下的 schema，给字符串编
`{"type":"string"}` 会声称「这个端点收 JSON 字符串」）。

TypeBox 的 schema 上挂着符号键（`Symbol(TypeBox.Kind)` / `Symbol(TypeBox.Optional)`），
`JSON.stringify` 会忽略它们，但 `RouteSpec.input` 的声明是「JSON Schema」——
所以读的时候做一次深拷贝收成纯 JSON。

### `reserved` 单独留一份

`defineRouteApp` 的第三个入参是「尚未实现但必须出现在路由表里」的端点（匿名探测靠它
区分 404 与 405）。它们既在 `routes` 里（合并结果），也在 `RouteApp.reserved` 里（原始清单）。

单独留一份的原因：OpenAPI 文档要描述的是**能调的端点**，而 `routes` 是「实现 + 预留」的
合并结果。少读这一份，文档会把未实现的端点一起发布出去，接口库于是为它们各生成一张卡片，
点「测试」得到 404 —— 看起来像后端坏了。

## 访问日志

`defineRouteApp` 建实例时**自动**挂上三条钩子，功能包什么都不用写：

```
[Request]  [GET] /system/dept/list     {routeKey, method, path, route, userId, tenantId, query, params, body, headers, clientIp}
[Response] [GET] /system/dept/list     {…, status: 200, durationMs: 3, responseKind: "object"}
[Response] [POST] /system/auth/login 失败  {…, status: 400, errorKind: "validation", errorMessage: "用户名或密码不正确"}
```

`message` 是给人扫的一行，`fields` 是给机器筛的结构化字段 —— 桥接层把两者一起写出，
所以「`grep '[Request]'` 看流量」与「按 `routeKey` / `status` 过滤」同时成立。

宿主只需要装一个**出口**（进程级，一次）：

```ts
// backend-ts/src/app/host/plugins.ts（应用插件 apply()）
const release = installRequestLog({ enabled: logLevel !== 'warn' && logLevel !== 'error', log: (entry) => logger.info(entry.message, entry.fields) })
root.effect(() => () => release())
```

出口是进程级的而不是 `defineRouteApp` 的入参：`RouteApp` 在**容器注入**那一刻就建好了
（`@Single(ApiController)` 的 eager 单例），而 `LOG_LEVEL` 要到插件阶段才解析完。按
「注册时传快照」接，症状是**日志永远不打、且没有任何报错** —— 与
`installRouteAuthAspect()` 同一条取舍。

### 为什么不是截图里那段 `mapResponse`

截图那种写法（`.onBeforeHandle('global', …)` + `.mapResponse('global', …)`）在本仓
**不生效**。`defineRouteApp` 固定 `aot: false`（见 `route-app.ts` 的 `ELYSIA_OPTIONS`），
实测（bun 1.4.2 / elysia 1.4.32）：

| 钩子 | `aot: false` 下的行为 |
| --- | --- |
| `mapResponse` | **一次都不触发**（`handle` 走 `createDynamicHandler`，不调 `event.mapResponse`） |
| `onAfterHandle` | 触发，同步，`ctx.response` 就是处理器的原返回值 |
| `onAfterResponse` | 触发，但被 `setImmediate` 推迟到响应写出之后 |
| `onError` | 触发，**第一个返回非空值的处理器赢** |

所以「渲染阶段」换成 `onAfterHandle`：同样是「处理器跑完、还没序列化」的时刻，但它真的会跑。
三条路径的分工是：正常返回记 `onAfterHandle`，抛错 / 校验失败 / 请求体坏记 `onError`，
**路由没命中不记**（同一 `routeKey` 下可能挂着多个 `RouteApp`，适配器逐个试 ——
在这里记「没命中」会让一条请求产出两三条日志而只有一条是真的）。

`onError` 必须排在平台自己的 `onError` **前面**：后者一定会 `return` 错误信封，
排在它后面 = 永远不执行、且不报错。`route-app.ts` 的链式顺序因此固定为
`derive → 日志三钩 → 平台 onError → 平台 onAfterHandle`。

另外两个实测事实写进了实现：`ctx.body` 在 `aot: false` 下是 `undefined`（请求体只能从
`derive` 给的 `rawBody` 读），`ctx.set.status` 可能是数字也可能是状态名（要过 `StatusMap`）。

### 两条通道：进了路由的，和没进的

上面那三条钩子挂在 Elysia 实例上，只能看见**进了 Elysia** 的请求。而下面这几类在
进 Elysia **之前**就被适配器拒了，一条钩子都不会触发：

| 情况 | 谁拒的 | 进 Elysia 了吗 |
| --- | --- | --- |
| 缺令牌 / 令牌失效 | `contexts.authenticated()` | 没有 |
| 路径没注册 | `matchRoute()` 抛 `RouteNotRegistered` | 没有 |
| 方法不对 | `matchRoute()` 抛 `MethodNotAllowed` | 没有 |
| `tenant-id` 不是整数 | `contexts.validate()` | 没有 |

只装路由钩子的话，这几类请求在日志里**完全不存在** —— 而它们恰恰是最常被问起的
那几类。所以适配器在自己的 `catch` 里补一条 `logRejectedRequest(...)`，两个通道共用
同一个出口、同一套字段名与脱敏判据：

```
[Request]  [GET] /system/dept/list   {layer: "adapter", method, path, path: "/system/dept/list", requestPath: "/admin-api/system/dept/list", query, headers}
[Response] [GET] /system/dept/list 失败  {layer: "adapter", status: 200, code: 401, errorKind: "authentication", errorMessage: "未登录或令牌已失效", durationMs: 2}
```

三个字段是这条通道独有的，各有各的用处：

- `layer: "adapter"` —— 有 `routeKey` = 进了某个功能包；`adapter` = 连路由都没进。
  缺了它，两者只差「一个字段有没有」，看不出是两种性质。
- `path` 是**剥掉 `API_PREFIX`** 之后的（与路由层同名同值），`requestPath` 才是原始
  URL（只在两者不同时出现）。不这么分，「按 path 分组数请求」会得到两批互不相交的
  键 —— 而这种分裂**不会报错**，只是让「这个端点被调了多少次」永远少一半。
- `code` 是信封里的业务码。旧协议绝大多数拒绝是 `http=200 + code=401`，只记 `status`
  的话日志里全是 200，而排障时问的正是「为什么 401」。两个数字不一致本身就是这个
  协议的特征。

这一层**不读请求体**：拒绝发生在「还没解析请求体」的时刻，读它会把流吃掉，而这条
请求不会再被转发 —— 日志里多一份正文，调用方少一份能复现的字节。

### 记录什么、不记录什么

- **记**：方法、路径、路由模板、路由模块键、状态码、耗时、登录用户与租户、查询参数、
  路径参数、请求体（脱敏后）、白名单请求头（9 个，含 `tenant-id` / `visit-tenant-id`）、客户端地址。
- **不记**：任何响应正文。响应可能是 SSE 流（`upload-progress/stream`）——读它会把流
  吃掉、让客户端永远收不到事件；对 JSON 响应再序列化一遍则让日志量随业务数据量线性
  增长，采集端按行切分时整批丢弃。截图里 `redact(await responseBody(value))` 那一句
  在有流式端点的宿主上不能照抄，这是一处**有意**的偏离。
- **脱敏**：键名命中即遮（`password` / `token` / `secret` / `credential` / `captcha` /
  `authorization` / `cookie` / …），单值超过 256 字符截断，集合超过 50 条截断，
  深度 6，`Error` 只留 name/message，二进制只留「多少字节 + content-type」。
  判据全在 `log-redaction.ts` 一处，`redact` / `summarizeBody` 也导出给宿主的启动期
  错误日志用 —— 同一个部署里不该有两套「什么算敏感」。

`tests/log-redaction.test.ts` 用端到端用例钉住这些边界：登录体的 `password` 变成 `***`、
上传体只剩字节数、失败请求走 `error` 而不是 `response`、`enabled: false` 时一条都不产出、
`HEAD` 重派后仍记客户端原本的方法；适配器那条通道另有六条（含「凭据头一个字节都不进
日志」与「`path` 与路由层同形」）。宿主侧再接一层 `backend-ts/tests/app/host-request-log.test.ts`：
出口装上了没有、`LOG_LEVEL` 是不是真开关、关停后出口有没有摘掉。

## OpenAPI 投影

```ts
const text = openApiTextOf({
  apps: routeAppsOf(root.di.getAll(ApiController)),
  info: { title: '水处理数字孪生平台', version: '0.1.0' },
  servers: [{ url: '/admin-api', description: '同源管理端前缀' }],
})
```

### 为什么不装 `@elysiajs/openapi`

那个插件按「一个 Elysia 实例 = 一份文档」工作，而本仓的应用是**一个** Elysia 之外的装配：
`LegacyHttpApplication` 把 45 个功能包的 `RouteApp` 合到一条请求链上。插件看到的是单包实例，
于是每份文档只描述自己那几十条端点，而接口库要的是**整套**。它还会带进 Swagger UI 的静态
资源与一个暴露开关 —— 那是宿主部署策略，不该由路由层决定。

纯函数的好处是可测：`tests/openapi.test.ts` 逐条钉住路径参数化、operationId 去重、
匿名 security、信封响应、确定性输出。

### 三条不编造的原则

1. **没有 schema 就没有 schema。** 请求体/查询参数只在功能包真的声明过校验时出现。
   多数旧端点靠 `receiveJsonBody` + 手写判据，凭空补一个 `{type:'object'}` 会让接口库
   生成一个「什么都不用填」的请求，然后在后端 400。
2. **路径参数从路径模板来。** `:code` / `{code}` 是路由本身的事实，不需要额外声明。
3. **响应只有信封形状。** 旧协议把业务码放在 `{code,data,msg}` 里、HTTP 恒 200，
   为每个端点各编一份 200 响应 schema 只会让文档变成「看起来精确的猜测」。
   唯一的例外是 `rawResponse` 端点（文件字节），它们标 `x-envelope: false`。

### 确定性

同一份路由表生成两次，`JSON.stringify` 结果逐字节相同：路径按码元字典序（不是
`localeCompare`，后者随 ICU 与系统语言变化）、方法按 `GET/POST/PUT/PATCH/DELETE/HEAD`、
operationId 的后缀按出现顺序。这是接口库增量同步的前提 —— 顺序抖动会让每条端点都被
判成「新增」。

被排除在文档之外的：`HEAD`（由适配器从 `GET` 派生）、`ALL` / `WS`（Elysia 的通配注册）、
`internal: true` 的路由（例如文档端点自己）。

## 验证

```bash
bun test tests                      # 114 条：路由层 + OpenAPI 投影 + 访问日志/脱敏 + 切面
bun x tsc --noEmit -p tsconfig.json
```

拆出去的两包各自的验证：

```bash
cd ../platform-http-contract && bun test tests && bun x tsc --noEmit -p tsconfig.json   # 11 条
cd ../platform-wire && bun test tests && bun x tsc --noEmit -p tsconfig.json            # 34 条
```

拆之前合并口径是 159 条（6 个文件），拆之后 11 + 34 + 114 = 159，条数守恒 —— 没有为了让
拆分「看起来干净」而丢掉用例。

## `ApiController.routeApp` 必须是 `abstract`（一条静默 404 的教训）

基类这一行看起来只是个类型细节，实际决定了「子类能不能用 getter」。三种写法的运行期
行为完全不同：

| 基类写法 | 子类 `get routeApp()` | `Object.hasOwn(instance, 'routeApp')` | 子类字段写法的 `tsc` |
| --- | --- | --- | --- |
| `readonly routeApp = undefined` | **被遮住 → `undefined`** | `true` | 通过 |
| `get routeApp() { return undefined }` | 正常 | `false` | **TS2610**（44 处） |
| `abstract readonly routeApp` | 正常 | `false` | 通过 |

**第一种**最危险：带初始值的字段在 ES2022 语义下会在*每个实例*上定义自有属性，
而自有属性遮住原型链上的 getter。`DatabaseSettingsController` 恰恰必须是 getter ——
它的 Service 挂着一条**可选**宿主端口（`DATABASE_DEPLOYMENT`），`cordis-ext` 会在
端口绑上之前 eager 实例化它，构造期赋值的字段会永久固化成 `undefined`。症状是
`/system/database-connection` 静默 404，而 `tsc`、包内用例、四个门禁脚本全绿
（`routeApp === undefined` 被解释成「本次不贡献路由」，那是合法语义）。
2026-11-29 是一条宿主契约用例（`controllers-manifest.test.ts` 的
「绑上 `DATABASE_DEPLOYMENT` 之后同一条路径变成 200/401」）把它逼出来的。

**第二种**在类型上把 `routeApp` 定成访问器，四十四处子类的字段写法集体 TS2610。

`abstract` 是唯一同时成立的三边：不在实例上留自有属性（getter 生效）、类型上是属性
（字段写法通过）、不发射代码。代价是**只贡献多条基址**的 Controller 要补一行
`override readonly routeApp = undefined`（现状：6 处）。

守卫用例在 `tests/route-app.test.ts` 的「`ApiController.routeApp` 不能是带初始值的字段」
——它靠 `Object.hasOwn` 判，因为 `abstract` 与「带初始值的字段」在类型层完全等价。
