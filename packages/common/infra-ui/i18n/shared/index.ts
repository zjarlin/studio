import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主 i18n 端口的唯一注册键。
 *
 * 键名固定为 `host:i18n`：容器绑定后 `InversifyBridge` 会按 `Symbol.keyFor(token)` 把它
 * 投影成 `ctx.get('host:i18n')`，功能包按名字读、页面按 `resolveService(HOST_I18N)` 读，
 * 两条读法是同一个对象。改名等于同时打断两边，且不会有编译错误 —— 只有运行时拿不到端口。
 */
export const HOST_I18N: Token<HostI18nPort> = Symbol.for('host:i18n')

/** 扁平词条表：整串键（`'iotAssembly.states.RUNNING'`）→ 译文。 */
export type LocaleMessages = Record<string, string>

/**
 * 宿主 i18n 端口。
 *
 * 页面与功能包只依赖这一个接口，不接触 vue-i18n 实例：换语言库、做 SSR 或让非 Vue 宿主
 * （Electron 主进程、Node 侧渲染）复用同一批组件时，改的是实现而不是每个组件。
 */
export interface HostI18nPort {
  /** 翻译一个扁平键。 */
  translate(key: string): string
  /** 宿主当前语言（如 `zh-CN` / `en-US`）。 */
  locale(): string
  /**
   * 合并一批功能包自带的词条（扁平键）。
   *
   * 写在契约里而不是让宿主「顺便多实现一个方法」：功能包在装载时就调它
   * （`iot-assembly` 把物模型 / 装配 / 采集三套文案并进宿主词表），
   * 这个能力缺了，装入该包会在 apply 阶段直接抛错。可选的端口方法会让调用方
   * 每次都要写 `?.` 或做存在性判断，而宿主实现从来都有 —— 那是假的灵活性。
   *
   * 同名键后者覆盖前者（与装配顺序一致）：功能包之间很少撞键，真撞了也是「后装的
   * 那个功能被显式启用」这一意图。宿主壳词条不参与覆盖，只在装配期一次性装入。
   * 独立预览与单元测试的兜底实现是空操作。
   */
  registerMessages(messages: LocaleMessages): void
}
