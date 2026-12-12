# `@zjarlin/aspectt`

TypeScript 的切面引擎，对标 JVM 生态的 **AspectJ**：用**切入点表达式**声明横切，
五类通知（`before` / `after` / `afterThrowing` / `afterFinally` / `around`），
织入到类、实例或路由处理器上，并且能回答「谁被织了、为什么」。

它只做与领域无关的横切能力：不认识 HTTP、租户、权限、数据库。**「鉴权切面」是
使用者写出来的**（本仓最完整的例子在 `@zjarlin/platform-http/backend/route-auth.ts`）。

## 为什么要有它

| 做法 | 缺口 |
| --- | --- |
| 每个 handler 第一行手写校验 | 漏写**不报错**，只是少一次鉴权；本仓曾累积 150 处 |
| 装饰器 + Proxy（本仓曾有过一套，已删除） | 只能选「类 + 方法名」，表达不出包 / 参数个数 / 组合条件；Proxy 不可摘除 |
| 手写中间件 | 只能覆盖一条调用链（HTTP），服务方法、定时任务、CLI 都要再来一套 |

切入点表达式补的正是第一列：它能**被解释**。织错一个包的典型症状是「某个端点凭空
多了一次鉴权」，而代码里那一行看起来完全正常 —— `explainPointcut()` 会逐条列出
「这个成员为什么命中 / 不命中」。

## 与 AspectJ 的概念对照

| AspectJ | 本包 | 说明 |
| --- | --- | --- |
| `@Aspect` + `@Pointcut` | `defineAspect({ pointcut, … })` | 一个纯对象，没有切面类 |
| `@Before` | `before` | 副作用（校验、审计、打点） |
| `@AfterReturning` | `after` | **正常返回**后跑，改不了返回值 |
| `@AfterThrowing` | `afterThrowing` | 抛错后跑，**不吞**异常 |
| `@After` | `afterFinally` | 无论成败都跑（等价 `try/finally`） |
| `@Around` | `around` | 必须自己 `return await next()` |
| `@Order(n)` | `order`（升序，默认 `0`） | 小的在外层 |
| `execution(* com.acme.Svc.*(..))` | `execution(* @zjarlin/x:Svc.*(..))` | 包名用 `:` 隔开，见下 |
| `within(@Anno *)` | `marked('Anno')` | TS 没有类注解反射，用标记名 |
| `args(String, int)` | `args(2)` 或 `execution(…(2))` | 类型被擦除，只剩**个数** |
| `proceed()` | `await next(...)` | `around` 必须自己返回结果 |
| LTW / CTW 织入器 | `weaveClass` / `weaveObject` / `applyAspects` / `createRouteWeaver` | 谁织入谁给签名 |
| `@annotation(x)` / `this(x)` / `target(x)` / `bean()` / `cflow()` | **解析期报错** | 运行期没有对应事实；给「永假」会静默失效 |

### 包分隔符为什么不是 `.`

AspectJ 用 `.` 分隔包（`com.acme.service.ComponentController`）。本仓的包名本身就是一个
标识（`@zjarlin/iot-device-ui`），里面带 `/` 与 `-`，用 `.` 会与「类名.成员名」撞车。
所以定：**`包名:类名.成员名`**，`:` 之前是包；不带 `:` 就是只看类名。
好处是 `explainPointcut` 输出的包名与 `package.json` 的 `name` 逐字一致，抄进 grep 就能定位。

## 快速开始

```ts
import { createAspectRegistry, defineAspect, weaveObject } from '@zjarlin/aspectt/shared'

const registry = createAspectRegistry()

registry.register(defineAspect({
  id: 'audit',
  // 任意类里、名字以 save 开头的**两参**方法
  pointcut: 'execution(* **.save*(2))',
  order: 10,
  before: (joinPoint) => console.log('写入', joinPoint.member.name, joinPoint.args),
  after: (joinPoint) => console.log('写入完成', joinPoint.member.name),
}))

const order = {
  saveOrder(id: number, amount: number) {
    return { id, amount }
  },
}

// 第二个参数是**切面列表**；返回句柄（`unweave` 摘除）
const handle = weaveObject(order, registry.all(), {
  className: 'OrderService',
  signature: { saveOrder: { parameterCount: 2 } },   // ← 见「签名是声明」
})

await order.saveOrder(1, 100)
// 写入 saveOrder [ 1, 100 ]
// 写入完成 saveOrder

handle.woven        // [{ name: 'saveOrder', aspectIds: ['audit'] }]
handle.unweave()    // 逆序摘除，原方法原样回来
```

织入是**就地**的：`weaveObject(order, …)` 直接换 `order` 上的方法并返回摘除句柄，
没有 `handle.target` 那一层包装。

### 签名是**声明**，不是反射

TS 在运行期拿不到参数个数（`fn.length` 对带默认值的参数是 0）。所以：

- `execution(…(..))` 与 `args(..)` 对**任意**参数个数成立；
- `execution(…(2))` / `execution(…())` / `args(2)` 需要签名里**声明过** `parameterCount`，
  否则**不命中**（而不是猜成 0 —— 那会让一条本该精确的切点变成全量）。

```ts
weaveObject(order, aspects, {
  signature: { saveOrder: { parameterCount: 2, isAsync: true } },
})
```

`(2)` 里的数字**就是个数**。`(*, *)` 是同一件事的另一种写法；
`(2, *)` 这种混写会**报错** —— 三位还是两位？没有第三种合理解释，猜比报错更糟。

### 五类通知的返回值语义

| 通知 | 返回 | 语义 |
| --- | --- | --- |
| `before` | `void \| Promise<void>` | 只做副作用 |
| `after` | `void \| Promise<void>` | **正常返回**后执行；返回值被忽略 |
| `afterThrowing` | `void \| Promise<void>` | 抛错后执行；**不吞**异常（自己抛错则替换原错误并保留 `cause`） |
| `afterFinally` | `void \| Promise<void>` | 无论成败（等价 `try/finally`） |
| `around` | **必须** `return` | 想沿用原结果必须 `await next()` 并返回它 |

`around` 必须显式返回是刻意的：AspectJ 里「忘了 `return proceed()`」的症状是
「接口全都返回 `null` 而类型检查全绿」。

唯一能改变控制流的是 `around`：不调 `next()` 是短路，自己 `catch` 是恢复。
把「吞掉错误」限制在一个地方，是因为横切里最危险的动作就是把业务异常变成成功。

### 顺序（洋葱）

`order` 升序在外层。给定 `A(0)`、`B(1)`：

```
A.before → B.before → 原方法 → B.after → B.afterFinally → A.after → A.afterFinally
```

`after` / `afterThrowing` / `afterFinally` 每层**成对**：某层的 `before` 跑过，
它的 `afterFinally` 就一定跑。

### 同步 / 异步是**声明**，不是按需

织入模式在织入时选：

| 模式 | 织入后的方法返回 | 通知体 |
| --- | --- | --- |
| `async`（默认） | 恒为 `Promise` | 同步 / 异步都行 |
| `sync` | 恒为普通值 | **必须同步**（返回 thenable 立刻抛 `AspectAsyncInSyncWeaveError`） |

```ts
const calc = { double: (n: number) => n * 2 }
const handle = weaveObject(calc, aspects, { className: 'Calc', mode: 'sync' })
calc.double(2)     // 4，不是 Promise
```

「按需异步」（同步输入就同步输出）被否决了：返回类型会取决于运行时，而 `await`
一个普通值在 TS 里合法 —— 漏写 `await` 的那一半调用点**不会报错**，只会静默拿到
一个 `Promise` 当字符串用。纯函数（标识派生、数值归一、时间格式化）必须显式写 `mode: 'sync'`。

## 接到 HTTP 路由层

`@zjarlin/aspectt/http` 提供三块：

1. `runInCall(frame, fn)` / `currentContext()` —— 基于 `AsyncLocalStorage` 的流程上下文。
   服务层因此可以**现取**登录态，而不必把 `HttpContext` 一路当形参传。
2. `createAuthAspect({ message })` —— 「非匿名路由必须有主体」这条切面本体。
3. `createRouteWeaver(...)` —— 每次分发时求值切面集合，把路由处理器包成 `marked('Route')`
   的成员（`routeKey` / `method` / `path` / `anonymous` 放进 `JoinPoint.context`）。

`@zjarlin/platform-http` 已经把这三块接进 `defineRouteApp`：任何功能包建出来的路由
默认就受保护，匿名需要在 `detail: { anonymous: true }` 里显式开口。

### 织进容器产出的单例

```ts
import { applyAspects, appliedAspectsOf, releaseAspects } from '@zjarlin/aspectt/backend'

applyAspects(service, { registry, className: 'OrderService' })
appliedAspectsOf(service)     // ['audit', …]
releaseAspects(service)       // 摘干净
```

`applyAspects` 返回实例本身（不是句柄），并且**幂等**：同一个实例重复激活不叠第二层
（容器对 `@Single` 的 provider 会反复 `get`，所以这条是硬要求）。要自己控制摘除时机，
用 `applyAspectsWithHandle(instance, options)` 拿 `AspectApplication`。
摘除是**逆序**的，热重载不残留切面。

## 诊断

```ts
import { explainPointcut, parsePointcut, memberOf } from '@zjarlin/aspectt/shared'

const member = memberOf({ className: 'Svc', packageName: '@zjarlin/x' }, 'save')
explainPointcut(parsePointcut('execution(* @zjarlin/x:Svc.list(..))'), member)
// {
//   matched: false,
//   steps: [
//     { label: 'execution(* @zjarlin/x:Svc.list(..))', matched: false,
//       reason: '成员名 save 不匹配 list' },
//   ],
// }
```

`explainPointcut` 接受**已解析**的表达式（`parsePointcut` 的产物），这样诊断与织入
走的是同一份解析结果。除此之外：`layersOf(target)` 给出每个成员命中的切面 id 快照。

## 为什么本仓只有一个 AOP 实现

`@zjarlin/cordis-ext` 里曾有过「标记 + 装饰器 + Proxy」那一套（`@Marked` / `@Around`），
它只能选「类 + 方法名」，且 Proxy 不可摘除 —— 两条都直接违反上面的取舍。
那套代码已经不在仓库里，所以**不要把装饰器版 AOP 再引回来**：新增横切一律用本包。

## 验证

```bash
bun test tests                              # 140 个用例
bun x tsc --noEmit -p tsconfig.json
bun run build                               # 生成 dist/（npm 产物）
```
