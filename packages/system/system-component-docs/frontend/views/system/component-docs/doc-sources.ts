// README 原文与截图的**构建期**来源。
//
// 与页面同切片：`import.meta.glob` 是 Vite 专属 API，`node --test` 跑不了，
// 所以纯逻辑全在 `doc-model.mjs` / `markdown.mjs`，这里只做「把文件读进来」。
//
// 为什么 README 要 `eager: true` + `?raw`：文档页是只读浏览，没有按需加载的收益，
// 反而会在切文档时闪一帧空白；README 全是几十 KB 级的纯文本，一次读进来最省事。
// 图片用 `?url`：交给 Vite 生成资源地址（开发期走 dev server，构建期进 `assets/`）。

/** 文档根：本文件在 `frontend/views/system/component-docs/`，上溯六层是 `packages/`。 */
const DOCROOT = '../../../../../../common/components/'

/** 一个包的 README；键是「相对 `common/components` 的路径」，与 `DOC_MODEL` 的 `doc` 同名。 */
const readmes = import.meta.glob('../../../../../../common/components/**/README.md', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

/** 组件自己的截图（只在 README 所在目录的 `docs/` 下）。 */
const images = import.meta.glob('../../../../../../common/components/**/docs/*.png', {
  query: '?url',
  import: 'default',
  eager: true
}) as Record<string, string>

/**
 * 把 glob 键（绝对路径里带 `../../..`）换成「相对 `common/components` 的路径」。
 *
 * 只保留 `DOC_MODEL` 登记过的 README：子模块说明（`frontend/composition/README.md`）不该出现在
 * 组件库文档里。图元夹具已搬出源码树（`migrations/fixtures/`），glob 读不到它们。
 */
function keysRelativeTo(record: Record<string, string>, prefix: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, value] of Object.entries(record)) {
    const index = path.lastIndexOf(prefix)
    if (index < 0) continue
    out[path.slice(index + prefix.length)] = value
  }
  return out
}

export const README_TEXT: Record<string, string> = keysRelativeTo(readmes, DOCROOT)
export const DOC_IMAGES: Record<string, string> = keysRelativeTo(images, DOCROOT)

/** 读一篇登记的 README；未登记或文件被删时返回空串（页面显示「文档缺失」而不是白屏）。 */
export function readmeOf(doc: string): string {
  return Object.hasOwn(README_TEXT, doc) ? README_TEXT[doc] : ''
}
