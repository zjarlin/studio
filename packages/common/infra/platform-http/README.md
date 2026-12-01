# @zjarlin/platform-http

REST 路由层：功能包只写 `defineRouteApp(...)`，宿主把它们合到一条请求链上（信封、鉴权、
404/405 判定、CORS 都在上层适配器里）。同一个 app 既能挂 `Bun.serve`，也能被契约测试当
内存处理器直接调 —— 没有第二套协议，也没有第二份业务实现。

## 三块

| 文件 | 内容 |
| --- | --- |
| `backend/route-app.ts` | `defineRouteApp` / `RouteApp` / `RouteSpec` / `RouteMeta` / `ApiController` / `routeAppsOf`，以及请求体、平台错误、客户端地址这些通道 |
| `backend/openapi.ts` | 路由表 → OpenAPI 3.1 文档的**纯函数**（`openApiDocumentOf` / `openApiTextOf`） |
| `backend/multipart.ts` | RFC 7578 的形状 + Ktor `PartData` 语义的解析器（协议层，不是某张表的业务判断） |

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
bun test tests                      # 68 条：路由层 + 平台错误 + OpenAPI 投影
bun x tsc --noEmit -p tsconfig.json
```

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
