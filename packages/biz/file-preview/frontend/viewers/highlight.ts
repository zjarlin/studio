/**
 * 代码高亮的共享注册表。
 *
 * 只注册用得到的语言（旧插件 `text.js` 的同一份清单），避免把全部语法打进首屏 chunk。
 * 单独成文件是因为 Markdown 渲染器也要用同一批语言与主题 —— 两处各注册一遍会
 * 让 highlight.js 的实例化发生两次，重复的 CSS 也会被打进两个 chunk。
 *
 * `github.css` 与语言模块一起做**动态** import：用户打开 10 MB 的 PDF 时不该
 * 先下载 200 KB 的高亮主题。`loadHighlight()` 由文本/Markdown 渲染器在真正需要时调用。
 */
import type { HLJSApi } from 'highlight.js'

let pending: Promise<HLJSApi> | undefined

/** 语言模块清单：键是 highlight.js 的语言名，值是动态 import。 */
const LANGUAGES: Record<string, () => Promise<{ default: unknown }>> = {
  plaintext: () => import('highlight.js/lib/languages/plaintext'),
  json: () => import('highlight.js/lib/languages/json'),
  xml: () => import('highlight.js/lib/languages/xml'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  ini: () => import('highlight.js/lib/languages/ini'),
  bash: () => import('highlight.js/lib/languages/bash'),
  python: () => import('highlight.js/lib/languages/python'),
  rust: () => import('highlight.js/lib/languages/rust'),
  go: () => import('highlight.js/lib/languages/go'),
  java: () => import('highlight.js/lib/languages/java'),
  kotlin: () => import('highlight.js/lib/languages/kotlin'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  css: () => import('highlight.js/lib/languages/css'),
  sql: () => import('highlight.js/lib/languages/sql'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
}

/** 扩展名 → 语言名。`Dockerfile` / `Makefile` 无扩展名，由调用方单独判。 */
export const EXTENSION_LANGUAGE: Record<string, string> = {
  json: 'json', xml: 'xml', html: 'xml', htm: 'xml', svg: 'xml', vue: 'xml',
  yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', conf: 'ini', env: 'ini',
  sh: 'bash', bash: 'bash', zsh: 'bash',
  py: 'python', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin',
  c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', cs: 'csharp',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  css: 'css', scss: 'css', less: 'css',
  sql: 'sql', md: 'markdown', markdown: 'markdown', mdx: 'markdown',
}

/**
 * 加载并注册全部语言，返回同一个 `hljs` 实例（幂等）。
 *
 * 重复调用返回同一个 Promise：两个查看器同时打开时不会各自注册一遍。
 * 失败时清空缓存 —— 一次网络 chunk 失败不该让「后面所有文件都不能高亮」。
 */
export function loadHighlight(): Promise<HLJSApi> {
  if (pending === undefined) {
    pending = (async () => {
      const [{ default: hljs }, ...modules] = await Promise.all([
        import('highlight.js/lib/core'),
        ...Object.values(LANGUAGES).map((load) => load()),
        import('highlight.js/styles/github.css'),
      ])
      const names = Object.keys(LANGUAGES)
      modules.forEach((module, index) => {
        const name = names[index]
        if (name !== undefined) {
          hljs.registerLanguage(name, (module as { default: () => unknown }).default as never)
        }
      })
      return hljs
    })().catch((error) => {
      pending = undefined
      throw error
    })
  }
  return pending
}

/** 文件 → 语言名；无匹配返回 `null`。 */
export function languageOf(name: string, extension: string): string | null {
  if (/^dockerfile$/i.test(name)) return 'bash'
  if (/^makefile$/i.test(name)) return 'bash'
  return EXTENSION_LANGUAGE[extension] ?? null
}
