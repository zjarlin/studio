// `markdown.mjs` 的类型面。
//
// 为什么单独写 `.d.mts` 而不是让宿主开 `allowJs`：宿主 `ui/tsconfig.json` 不开 `checkJs`，
// `.mjs` 在那边会被推断成 `any`，`CardMatrix` 的泛型参数随之退化成 `unknown`
// （模板里 `item.id` / `item.docs` 全部报 TS18046）。同目录的 `.mjs` 是本文件的唯一实现，
// 这里只描述导出形状 —— 与 `ui-kit/features/navigation/*.d.mts` 同一惯例。

/** 行内片段。渲染侧逐个 `v-for`，不拼 HTML 字符串。 */
export type InlineSpan =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; spans: InlineSpan[] }
  | { kind: 'em'; spans: InlineSpan[] }
  | { kind: 'link'; href: string; spans: InlineSpan[] }
  | { kind: 'image'; alt: string; src: string }

/** 块级节点。表格单元格是**原文**，渲染前还要过一次 `parseInline()`。 */
export type MarkdownBlock =
  | { kind: 'heading'; level: number; id: string; text: string; spans: InlineSpan[] }
  | { kind: 'paragraph'; text: string; spans: InlineSpan[] }
  | { kind: 'list'; ordered: boolean; items: { text: string; spans: InlineSpan[] }[] }
  | { kind: 'table'; head: string[]; align: string[]; rows: string[][] }
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'quote'; blocks: MarkdownBlock[] }
  | { kind: 'rule' }
  | { kind: 'image'; src: string; alt: string; title: string }

/** 目录项：只收一级到三级标题，锚点与标题块共用同一个 `id`。 */
export interface TocItem {
  id: string
  level: number
  text: string
}

export function splitTableRow(line: string): string[]

export function parseMarkdown(source: string): { blocks: MarkdownBlock[]; toc: TocItem[] }

export function parseInline(text: string): InlineSpan[]

export function plainText(spans: readonly InlineSpan[]): string
