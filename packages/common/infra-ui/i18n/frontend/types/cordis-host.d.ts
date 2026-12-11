// `host:i18n` 在 Cordis 上的投影形状。
//
// 唯一注册表是 Inversify 容器：`root.di.bindInstance(HOST_I18N, port, { cordisValue: (p) => p })`
// 把端口对象按 `Symbol.keyFor(token)`（即 `host:i18n`）投影到 `ctx.get()`。
// 这条 i18n 绑定显式传了 `cordisValue`（默认投影是 `{ value }`），所以 Cordis 侧拿到的
// 就是端口对象本身 —— 历史业务插件长期写 `ctx.get('host:i18n')!.value` 取 vue-i18n 实例，
// `registerMessages` 又直接挂在端口上，两种读法都要能通过类型检查。
//
// 声明放在本包而不是 ui-kit：形状跟端口契约同一处演进，否则改了端口还要去另一个包改类型边。
//
// 位置在 `frontend/types/` 而不是 `frontend/` 根：与 ui-kit 的
// `frontend/types/cordis-host.d.ts` 同一约定 —— 这类**全局增强**只由消费方项目的
// tsconfig `include` 显式带上，不进本包的 `include`。原因见 tsconfig 顶部注释：
// 它一旦和跨包源码同处一个 program，会让 `@deepseek-ai/cordis` 的类型出现两份模块身份。
import type { VueI18nInstance } from '../vue.ts'
import type { HostI18nPort } from '../../shared/index.ts'

/** 端口在 Cordis 上的完整形状：端口方法 + `value`。 */
export type CordisI18nPort = HostI18nPort & { readonly value: VueI18nInstance }

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'host:i18n': CordisI18nPort
    hostI18n: CordisI18nPort
  }
}
