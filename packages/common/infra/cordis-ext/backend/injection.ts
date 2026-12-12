// 参数装饰器：**不依赖宿主是哪一半**，只登记 Inversify 元数据。
//
// 这些函数原来直接写在 `backend/index.ts` 里，于是浏览器/移动侧为了让
// `shared/api.ts` 拿到 `@Single` / `@inject`，只能 import 后端宿主入口
// （`@zjarlin/cordis-ext/backend`）—— 分层门禁 `plugin-backend-import` 判的正是这件事。
// 实现搬到这里后，`backend` / `frontend` / `shared` 三个入口转出的是同一批函数对象，
// 装饰器注册表仍只有 `providers.ts` 里那一份进程级单例。
import 'reflect-metadata'
import {
  inject as inversifyInject,
  multiInject as inversifyMultiInject,
  optional,
  unmanaged as inversifyUnmanaged,
} from 'inversify'

import type { ServiceIdentifier } from 'inversify'
import type { ServiceToken } from './tokens.ts'
import { registerOptionalInjection } from './optional-injection.ts'

/**
 * 参数注入：token 保持为类型化 class/symbol。
 *
 * 装饰器只登记元数据，不依赖宿主是哪一半 —— 后端功能包 import
 * `@zjarlin/cordis-ext/backend`、共享实现 import `@zjarlin/cordis-ext/shared`，
 * 拿到的是同一个函数。
 */
export function inject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyInject(token)
}

/**
 * 「有就注入，没有就是 `undefined`」—— 只给**可选的宿主端口**用。
 *
 * 与 `inject` 的区别只有一条，但后果很大：`inject` 在没有绑定时抛
 * `BINDING_NOT_FOUND`（实测 `kind === 2`），而 `getAll()` 会把这个异常原样抛出去
 * —— 于是**一个可选端口缺失，整批 provider 一起解析失败**。
 *
 * 用它的纪律：功能包内部依赖缺失是装配错误，必须继续用 `inject` 响亮失败；
 * 消费方要显式判空并给出确定语义（典型是 Controller 把 `routeApp` 置为
 * `undefined`，由 `routeAppsOf` 跳过）。
 */
export function optionalInject<T>(token: ServiceToken<T>): ParameterDecorator {
  const markInjected = inversifyInject(token) as ParameterDecorator
  const markOptional = optional() as ParameterDecorator
  // 顺序不能反：`optional()` 是**改已有元数据**（`updateMetadataOptional`），
  // 它作用在 `inject()` 刚写下的那条记录上。反过来先标 optional、再注入，
  // `inject()` 会整条覆盖掉可选位，症状是「标了可选却仍然 BINDING_NOT_FOUND」。
  return (target, propertyKey, parameterIndex) => {
    markInjected(target, propertyKey, parameterIndex)
    markOptional(target, propertyKey, parameterIndex)
    // 额外记一笔「这个类的这一位是可选的」：桥接用它决定「现在能不能安全实例化」。
    // 少了这一步，`publishDecoratedProviders()` 会在端口绑定之前就把单例建出来、
    // 把 `undefined` 冻进去（见 `optional-injection.ts` 文件头的实测）。
    // 构造参数装饰器的 `target` **就是类本身**（不是原型，也不是实例）：
    // 实测 `typeof target === 'function'`、`target.constructor.name === 'Function'`。
    // 写成 `target.constructor` 会把登记键记成 `Function`，于是桥接永远查不到
    // 「这个类有可选端口没绑」，缺陷照旧。
    registerOptionalInjection(target as Function, token as ServiceIdentifier<unknown>)
  }
}

/** 多实现注入，等价于 Inversify 的 multiInject。 */
export function multiInject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyMultiInject(token)
}

/**
 * 「这一位容器不要管」—— 等价于 Inversify 的 `unmanaged`。
 *
 * 用在**可选的第二参数**上（用例要注入夹具实现的那种）：
 *
 * ```ts
 * constructor(
 *   @inject(GRM_DB) private readonly db: PostDbConnection,
 *   @unmanaged() contracts?: LowcodeContractResolver,
 * ) { … }
 * ```
 *
 * 不标它会直接炸，而且炸在**桥接构造期**而不是取用时：TypeScript 里可选参数的
 * `constructor.length` 仍然把它算进去（实测 `length = 2`），Inversify 于是要求
 * 两位都有注入元数据，缺一位就抛
 * `Found unexpected missing metadata on type "X"` —— 那时所有 `@Single` 都还没装配，
 * 整个宿主起不来。标了 `@unmanaged()` 之后这一位既不计入「必须注入」，
 * 调用方仍然可以手动传。
 */
export function unmanaged(): ParameterDecorator {
  return inversifyUnmanaged()
}
