// 词条表与查表语义。
//
// 这里只有**共享壳**自己的词条（应用壳 + 账号/登录）。组件级通用词条在 `./page`，
// 由 `I18nCompiletimePlugin` 装配时叠在壳词条前面（`frontend/vue.ts` 的 `translate`：
// `pageMessages[key] ?? t(key)`）—— 两表键集互不重叠，`tests/messages.test.ts` 守着这条，
// 一旦有人往两张表里写同一个键，测试会直接红，而不是让「谁盖住谁」变成运气问题。
//
// 业务包词条同样不在这里：功能包在装载时调 `registerMessages()` 显式并入，
// 公共包不反向依赖 `biz/`。
import { messages as shellMessages } from './zh-CN.ts'
import { messages as accountMessages } from './account.ts'

const defaults: Record<string, string> = { ...shellMessages, ...accountMessages }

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
