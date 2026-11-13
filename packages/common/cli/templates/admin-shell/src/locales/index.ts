import { messages as shellMessages } from './zh-CN'
import { messages as exampleMessages } from '@/features/examples/messages'

import { messages as accountMessages } from '@/features/account/messages'

// 登录页词条（`login.*`）随登录页一起搬到 `@zjarlin/feature-login`，
// 由宿主 `compat/host.ts` 把 `@zjarlin/feature-login/messages` 合并进 `configureHostI18n`。
// 这里不再持有它们：词条与用到它们的组件必须同包。
const messages: Record<string, string> = {
  ...shellMessages,
  ...exampleMessages,
  ...accountMessages
}

export const t = (key: string): string => messages[key] ?? key
