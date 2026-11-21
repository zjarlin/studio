import { messages as shellMessages } from './zh-CN.ts'
import { messages as accountMessages } from '../features/account/messages.ts'

const defaults = { ...shellMessages, ...accountMessages }

// 共享壳只携带自身词条，业务包由宿主显式装配，避免 common 反向依赖 biz。
export const messages: Record<string, string> = { ...defaults }

/** 替换宿主词条集合；保留对象身份，重复装配不残留上一次的业务键。 */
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

/** vue-i18n 的 flatJson 会改写入参，必须给它副本。 */
export const copyMessages = (): Record<string, string> => ({ ...messages })

export const t = (key: string): string => messages[key] ?? key
