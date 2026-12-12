# aspectt Agent 使用指南

`@zjarlin/aspectt` 是 TypeScript 的切面引擎（对标 JVM AspectJ）。**新增横切一律用它**，
不要再写第二套「标记 + 装饰器」AOP。

## 职责边界

- 只做与领域无关的横切：切入点表达式、五类通知、类 / 实例 / 路由织入、命中诊断。
- **不认识 HTTP、租户、权限、数据库**。`http/` 子入口只提供「结构型适配」：
  流程上下文（`AsyncLocalStorage`）、路由层切入点（`marked('Route')`）、鉴权切面。
  「401 该说什么话」是宿主协议，由 `@zjarlin/platform-http` 决定。
- 零运行时依赖（`node:async_hooks` 只出现在 `http/`）。浏览器侧不 import 它。

## 三个入口

| 入口 | 内容 | 谁用 |
| --- | --- | --- |
| `.` / `./shared` | 表达式、通知、织入、注册表、诊断 | 任何宿主 |
| `./backend` | `applyAspects` / `applyAspectsWithHandle` / `releaseAspects` / `appliedAspectsOf` / `createAspectScope` | DI 容器激活单例时 |
| `./http` | `runInCall` / `currentContext` / `createAuthAspect` / `createRouteWeaver` | HTTP 路由层 |

`shared/` 是引擎，`backend/` 是「容器才知道的三件事」（何时织、织几次、何时摘），
`http/` 是「路由层才知道的两件事」（一次分发建一帧、匿名与否在 `detail` 里）。
三者不互相 import 反向的：`shared` 不认识 `backend`/`http`。

## 必须遵守的约定

- **切入点语法固定**：`包名:类名.成员名(参数个数)`，包名用 `:`（不是 AspectJ 的 `.`）。
  `marked('X')` 代替 `within(@Anno *)`；`args(n)` 只认个数；未知函数**报错**。
  加新语法前先问：「运行期真的拿得到这个事实吗」—— 拿不到就报错，不要给「永假」。
- **`around` 必须显式返回**。`after` / `afterThrowing` / `afterFinally` 的返回值被忽略、
  抛错继续传播（自己抛错则替换原错误并保留 `cause`）。唯一能改变控制流的是 `around`。
- **同步 / 异步是声明**：`mode: 'async'`（默认）恒 Promise，`mode: 'sync'` 恒普通值
  （异步通知当场抛 `AspectAsyncInSyncWeaveError`）。纯函数必须显式写 `'sync'`。
- **签名是声明不是反射**：`parameterCount` 不在 `WeaveOptions.signature` 里声明时，
  `(n)` / `args(n)` **不命中**（不猜成 0）。`(2)` 里的数字是**个数**，`(2, *)` 混写报错。
- **摘除必须逆序**：`unweave()` / `releaseAspects()` 只能逆着织入顺序调；否则抛错。
  静默覆盖会让外层那层切面的通知凭空消失。
- **注册表默认是进程级**（`processAspectRegistry`）。测试与「按请求装配」用
  `createAspectRegistry()`，否则同一进程里的切面会互相看见。
- **`JoinPoint.context` 是不透明槽**：核心不解释，写入方与读取方都是集成层
  （见 `http/route-target.ts`）。不要往 `AspectMember` 里塞 HTTP 概念。

## 常见错误

| 症状 | 原因 |
| --- | --- |
| 切面「登记了但不生效」 | 织入是**快照**；织入之后再 `register` 不会应用到已织入的成员（路由织入器例外：它每次分发求值） |
| `release()` 不存在 | 句柄上是 `unweave()`；`applyAspects` 返回实例本身，不是句柄 |
| `woven.target` 不存在 | 织入是**就地**的，直接用原对象 |
| 带个数的切点不命中 | 忘了在 `signature` 里声明 `parameterCount` |
| `within(marked('X'))` 报错 | `marked('X')` 本身就是切入点，`within(...)` 只收类名 |
| 纯函数拿回 Promise | 没写 `mode: 'sync'` |
| 用途例跑绿、跑整目录变 401 | 进程级注册表被别的文件装了切面；用 `createAspectRegistry()` |

## 文档约定

`README.md` 里每个例子都在 `tests/readme.test.ts` 里真跑一遍。**改 API 必须同时改那份
用例**：这份 README 第一次跑就抓到三处文档错误（`woven.target`、`release()`、
`within(marked(…))`）和一个真 bug（`(2)` 只命中单参方法）。三处文档错误都**能通过
类型检查**，所以「编译过 + 读一遍觉得对」不是判据。

## 只有一个 AOP 实现

`@zjarlin/cordis-ext` 里曾有过「标记 + 装饰器 + Proxy」那一套（`@Marked` / `@Around`），
已不在仓库里。**不要把装饰器版 AOP 再引回来**：它只能选「类 + 方法名」、Proxy 不可摘除，
两条都直接违反 `backend/index.ts` 里那张取舍表。新增横切一律用本包。

## 验证

```bash
bun test tests                              # 140 个用例
bun x tsc --noEmit -p tsconfig.json
bun run build                               # 生成 dist/（npm 产物）
```
