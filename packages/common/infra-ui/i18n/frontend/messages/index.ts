// 词条表与查表语义。
//
// 内置三张表（壳 / 账号 / 组件通用）**全部**进 `defaults`，因为它们都是「内置」：
// 只把壳与账号并进来、组件表只叠在 `HOST_I18N` 端口的 `translate()` 上，曾经出过一个
// 只在特定入口可见的坑 —— `@zjarlin/ui-ports/host` 的 `message.confirm()` 用的是本模块的 `t()`，
// 于是确认框标题/按钮显示 `common.confirmTitle` / `common.ok` / `common.cancel`，
// 而同一页面里走 `useI18n()` 的正文却是中文。同一个键在两条路径上查两张表，
// 谁缺表只看调用方顺手 import 了哪一个。
//
// 所以判据改成：**`t()` 能看到的内置词条 = 宿主端口能看到的内置词条**。
// `frontend/vue.ts` 只用 `copyMessages()` 建 vue-i18n 实例，不再单独叠 `page.ts`；
// 三表键集仍互不重叠（`tests/messages.test.ts` 守着），合并顺序只影响将来的重复键。
//
// 业务包词条同样不在这里：功能包在装载时调 `registerMessages()` 显式并入，
// 公共包不反向依赖 `biz/`。
import { messages as componentMessages } from './page.ts'
import { messages as shellMessages } from './zh-CN.ts'
import { messages as accountMessages } from './account.ts'

// 组件通用词条放最前：它与另外两张表键集互不重叠，顺序是给「将来万一重复」的确定性 ——
// 壳/账号的表更具体，覆盖组件表的泛化文案。
const defaults: Record<string, string> = {
  ...componentMessages,
  ...shellMessages,
  ...accountMessages
}

/** 装配期词条集合；`configureMessages()` 原地替换内容，对象身份保持不变。 */
export const messages: Record<string, string> = { ...defaults }

/**
 * 替换宿主词条集合；保留对象身份，重复装配不残留上一次的业务键。
 *
 * 内置表在前、调用方传入的来源在后：同一批装配里后者覆盖前者，
 * 而上一轮业务键会被整体清掉（否则热重载后旧页面的词条会一直留着）。
 */
export const configureMessages = (...sources: Record<string, string>[]): void => {
  for (const key of Object.keys(messages)) {
    delete messages[key]
  }
  Object.assign(messages, defaults, ...sources)
}

/** 由自注册功能插件追加自己的扁平词条，不覆盖其他功能包。 */
export const mergeMessages = (...sources: Record<string, string>[]): void => {
  Object.assign(messages, ...sources)
}

/**
 * 给 vue-i18n 的副本。
 *
 * `flatJson: true` 会把整串键**展开成嵌套对象写回入参**（它是就地改写的），直接把
 * `messages` 交出去，第一次 `createI18n` 之后模块里的扁平表就变成了嵌套表，
 * `t('settings.title')` 再也查不到 —— 症状是「刷新后有一半文案变回键名」。
 * 每次装配只交出副本。
 */
export const copyMessages = (): Record<string, string> => ({ ...messages })

/** 扁平查表；缺词条时原样返回键名（用户看到能定位的键，而不是空白）。 */
export const t = (key: string): string => messages[key] ?? key
