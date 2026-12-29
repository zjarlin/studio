---
name: aspectt
description: 用 @zjarlin/aspectt 写横切（切面、切入点表达式、通知、织入、摘除、诊断）。新增鉴权/审计/打点等横切时使用，不要再写第二套"标记 + 装饰器" AOP。
---

# `@zjarlin/aspectt`：TypeScript 切面引擎（对标 AspectJ）

切入点是**字符串表达式**，可以被 `explainPointcut` 解释出「为什么命中/不命中」。
`shared/` 是引擎，`backend/` 管容器单例的织/摘，`http/` 接路由层；`shared` 不认识另两个。
只做领域无关的横切，不认识 HTTP / 租户 / 权限 / 数据库。

语法：`execution(<返回类型> <包名:类名.成员名>(<参数>))`。
包名用 `:` 隔开（不是 AspectJ 的 `.`）；省略包名 = 任意包。
通配：`*` = 除分隔符外的任意字符，`**` = 含分隔符的任意字符（可零段）。
分隔符：类名段（`包:类`）用 `:`，方法名段与参数列表用 `.`。

## 用法：每个一个案例

### 任意包、任意类、任意方法

```ts
// 任意包 + 任意类 + 任意方法 + 任意参数
'execution(* *(..))'
// 任意包 + 任意类 + 方法名以 save 开头 + 任意参数
'execution(* **.save*(..))'
```

### 任意类名 / 任意方法名开头结尾

```ts
'execution(* *Controller.*(..))'      // 类名以 Controller 结尾
'execution(* *Service.*(..))'         // 类名以 Service 结尾
'execution(* *.*(..))'                // 任意类、任意方法（任意包）
'execution(* **.*save(..))'           // 任意包 + 任意类 + 方法名以 save 结尾
'execution(* **.*Controller*(..))'     // 任意包 + 任意类 + 方法名含 Controller
'execution(* @zjarlin/*:*Controller.*(..))' // @zjarlin 下任意包里类名以 Controller 结尾
'execution(* **.save*Handler(..))'    // 方法名以 save 开头、以 Handler 结尾
```

### 包名通配

```ts
'execution(* @zjarlin/iot-assembly-ui:*.*(..))'  // 指定包名
'execution(* @zjarlin/*:*.*(..))'                // @zjarlin 下任意包
'execution(* @zjarlin/system-*:*.*(..))'         // system- 开头
'execution(* @zjarlin/**/*:*Controller.*(..))'   // 任意深子路径（`**`）
```

### 指定类或方法

```ts
'execution(* ComponentController.list(..))'   // 省略包名：任意包里的 ComponentController.list
'execution(* Svc.*(..))'                      // 任意包里类名 Svc 的所有方法
```

### 参数个数：`(..)` 任意，`()` 零参，数字是个数

```ts
'execution(* **.save*(2))'            // 两参（数字就是个数）
'execution(* ComponentController.list(*, *))'  // 等同 (2)
'execution(* ComponentController.list())'      // 零参
'args(2)'                            // 任意成员 + 两参
```

`parameterCount` 必须在 `WeaveOptions.signature` 里**声明**；未声明的成员带个数的切点**不命中**，不猜 0。
`(2, *)` 把「个数」与占位符混写 → 解析报错。

### `within` 只看类，`marked` 看类标记

```ts
'within(ComponentController)'                              // 任意包里的同名类
'within(@zjarlin/iot-assembly-ui:ComponentController)'     // 包 + 类
"marked('Transactional')"                                  // 类上带该标记（替代 within(@Anno *)）
"marked('Single', 'Transactional')"                         // 多个标记任一命中
```

### 组合与优先级

```ts
"execution(* *Controller.*(..)) && marked('Route')"   // 与
'within(NotFound) || within(ComponentController)'     // 或
"execution(* *(..)) && !marked('Skip')"               // 非（! > && > ||）
```

### 五类通知 + 顺序

```ts
registry.register(defineAspect({
  id: 'audit',
  pointcut: 'execution(* **.save*(2))',
  order: 10,                                   // 升序，小的在外层
  before: (jp) => console.log('写入', jp.member.name),
  after: (jp) => console.log('写入完成'),          // 正常返回后，改不了返回值
  afterThrowing: (jp) => console.log('失败', jp.error), // 不吞异常
  afterFinally: (jp) => console.log('结束'),        // 无论成败
  around: async (jp, next) => {                    // 必须自己 return await next(...)
    const result = await next(...jp.args)
    return result
  },
}))
```

`order` 升序在外层；某层 `before` 跑过，该层 `afterFinally` 必跑。
只有 `around` 能改控制流：不调 `next()` = 短路，自己 `catch` = 恢复。

### 织入 / 摘除（就地）

```ts
const handle = weaveObject(order, registry.all(), {
  className: 'OrderService',
  signature: { saveOrder: { parameterCount: 2 } },  // 声明参数个数 / isAsync
  mode: 'async',                                    // 默认；'sync' 恒返回普通值
})
await order.saveOrder(1, 100)     // 就地：直接用原对象，没有 handle.target
handle.woven                      // [{ name: 'saveOrder', aspectIds: ['audit'] }]
handle.unweave()                  // 逆序摘除，原方法回来
```

`mode: 'sync'` 里通知只能同步，通知返回 thenable 立刻抛 `AspectAsyncInSyncWeaveError`。
纯函数（数值归一、时间格式化）显式写 `mode: 'sync'`。

### 容器单例（幂等）

```ts
import { applyAspects, appliedAspectsOf, releaseAspects } from '@zjarlin/aspectt/backend'

applyAspects(service, { registry, className: 'OrderService' })  // 返回实例本身，幂等
appliedAspectsOf(service)      // ['audit']
releaseAspects(service)        // 逆序摘干净
```

### 诊断

```ts
const expression = parsePointcut('execution(* @zjarlin/x:Svc.list(..))')
explainPointcut(expression, memberOf({ className: 'Svc', packageName: '@zjarlin/x' }, 'save'))
// { matched: false, steps: [{ label, matched: false, reason: '成员名 save 不匹配 list' }] }
```

`layersOf(target)` 给出每个成员命中的切面 id 快照。

## 规则

- 切入点函数写错就报错；`@annotation` / `this` / `target` / `bean` / `cflow` 解析期报错（运行期无事实）。
- `within(marked('X'))` 报错：`marked('X')` 本身就是切入点，`within(...)` 只收类名。
- 摘除必须逆序：`unweave()` / `releaseAspects()` 逆织入顺序，否则抛错。
- 注册表默认进程级（`processAspectRegistry`）；测试 / 按请求装配用 `createAspectRegistry()`。
- `JoinPoint.context` 是不透明槽，集成层写读，核心不解释。
- 织入是**快照**：织入后再 `register` 不会应用到已织入成员（路由织入器例外）。
- 句柄上是 `unweave()`，不是 `release()`；没有 `woven.target`。
- 只有这一个 AOP 实现；不要把「标记 + 装饰器 + Proxy」那套引回来。

## 验证

```bash
bun test tests
bun x tsc --noEmit -p tsconfig.json
bun run build
```

文档里的每个例子都在 `tests/readme.test.ts` 真跑一遍；改 API 同时改它。
