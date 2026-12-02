/**
 * 运行期资源「菜单上级路径」的判据 —— **唯一一份**。
 *
 * 三个消费者，都必须是同一条规则，否则会出现「写侧存进去了、读侧按顶层渲染」这种
 * 最坏的形状（页面上看不出错，只是位置不对）：
 *
 * | 消费者 | 文件 | 用法 |
 * | --- | --- | --- |
 * | 读侧解析 | `database-runtime.ts` 的 `menuParentPathOf()` | 非法值按 `undefined`（顶层）继续 |
 * | 写侧校验 | `registration.ts` 的 `registrationProblemsOf()` | 非法值 → `error`，保存 400 |
 * | 前端装配 | `ui-kit/features/navigation/resource-menus.mjs` | 同一判据的 `.mjs` 副本（浏览器不能 import 后端 TS） |
 *
 * 前端那侧不能 import 这个文件（它是 `.ts` 且带后端依赖链），所以判据要在两边
 * **各自被用例钉住**：`resource-menus.test.mjs` 与 `registration.test.ts` 断言的
 * 接受/拒绝集合完全一致。改这条规则必须同时改两处与两处用例。
 *
 * ## 为什么是绝对路径而不是目录名
 *
 * 按中文名匹配有两个实测缺陷（2026-12-01 修）：目录改名会让所有资源掉回顶层；
 * 目录不存在时自建的占位目录 `path` 取「第一个遍历到的资源编码」，同一份登记换个
 * 顺序就换一套 URL。绝对路径与 `v-meta` 的 `parent: '/infra'` 是同一个概念。
 */
export function normalizeMenuParentPath(value: string): string | null {
  const text = value.trim()
  if (!text.startsWith('/')) return null
  // `\\` 与空白都会造出「看起来像路径、拼出来对不上」的值；`?` / `#` 会截断 URL。
  if (text.includes('//') || /[?#\\\s]/.test(text)) return null
  const segments = text.replace(/^\/+/, '').replace(/\/+$/, '').split('/')
  if (segments.length === 0) return null
  if (segments.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null
  return `/${segments.join('/')}`
}
