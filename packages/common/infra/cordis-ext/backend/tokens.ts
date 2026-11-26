// 本文件刻意零依赖：页面图元沙箱与截图夹具会把 `tokens.ts` / `resolver.ts`
// 原样编进浏览器包，多一个运行时 import 就多一份（Inversify、装饰器反射）要打进沙箱。
// 因此下面的构造器类型按结构声明，与 Inversify 的 `Newable` / `AbstractNewable` 等价。

/** 不依赖字符串的服务标识符；接口契约请使用抽象类或 createToken 创建的 symbol。 */
export type Token<T> = symbol & { readonly __serviceType?: T }

/** 构造器形状（与 Inversify `Newable` 结构一致）。 */
export type ServiceConstructor<T> = new (...args: any[]) => T

/** 抽象构造器形状（与 Inversify `AbstractNewable` 结构一致）。 */
export type AbstractServiceConstructor<T> = abstract new (...args: any[]) => T

/**
 * 可注入的服务标识符：类、抽象类或 symbol token。
 *
 * 抽象类必须留在联合里：`CompiletimePlugin`、各功能包的服务契约都是抽象类 token，
 * 少一项就会在 `@Single(XxxService)` 处报「抽象构造器不能赋给非抽象构造器」。
 */
export type ServiceToken<T> =
  | ServiceConstructor<T>
  | AbstractServiceConstructor<T>
  | Token<T>
