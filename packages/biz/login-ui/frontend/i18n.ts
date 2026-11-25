import { t as shellTranslate } from '@zjarlin/i18n/messages'
import { messages } from './messages'

/**
 * 本包的翻译函数：先查包内词条，再回落到共享壳的词条表。
 *
 * 登录页词条（`login.*`）必须与用到它们的组件同包，否则只装功能包、没改宿主词条表的
 * 应用会看到直出的键名。`app.darkMode` / `account.username` 这类仍属共享壳，
 * 走 ui-kit 的表；不经过宿主 i18n 端口是为了让独立预览与 `node --test` 也能解析。
 */
export const t = (key: string): string => messages[key] ?? shellTranslate(key)
