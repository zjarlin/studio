/**
 * 渲染器注册表：`Renderer` → 懒加载模块。
 *
 * `Record<Renderer, …>` 而不是裸对象：`shared/models.ts` 里新增一个渲染器标识时，
 * 这里会**类型报错**，而不是等用户打开某个扩展名才发现白屏。
 *
 * 所有渲染器共用一个函数签名（`contract.ts`），因此这张表只有「谁对应谁」，
 * 没有参数适配。`media.ts` 导出两个具名函数（video / audio），在这里拆成两条。
 */
import type { Renderer } from '../../shared/models.ts'
import type { Viewer } from './contract.ts'

const VIEWERS: Record<Renderer, () => Promise<Viewer>> = {
  image: () => import('./image.ts').then((module) => module.default),
  video: () => import('./media.ts').then((module) => module.video),
  audio: () => import('./media.ts').then((module) => module.audio),
  pdf: () => import('./pdf.ts').then((module) => module.default),
  markdown: () => import('./markdown.ts').then((module) => module.default),
  docx: () => import('./docx.ts').then((module) => module.default),
  xlsx: () => import('./xlsx.ts').then((module) => module.default),
  dwg: () => import('./dwg.ts').then((module) => module.default),
  model: () => import('./model.ts').then((module) => module.default),
  text: () => import('./text.ts').then((module) => module.default),
  archive: () => import('./archive.ts').then((module) => module.default),
  download: () => import('./download.ts').then((module) => module.default),
}

/** 加载渲染器；标识不认识时回退到下载（后端与前端表不同步时的兜底）。 */
export async function loadViewer(renderer: Renderer): Promise<Viewer> {
  const factory = VIEWERS[renderer] ?? VIEWERS.download
  return factory()
}

export function renderers(): Renderer[] {
  return Object.keys(VIEWERS) as Renderer[]
}
