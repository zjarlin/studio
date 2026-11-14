import request from '../host/request'
import type { DrawingScene } from '../graphics/scene.mjs'
import type { ScadaResource, ScadaViewState } from '../workspace/view-store'

export interface PageSummary {
  code: string
  name: string
  revision: string
  screenCode: string
  publishedAt: number
}

export interface PageRelease extends PageSummary {
  stateRevision: string
  assets: ScadaResource[]
}

const base = '/iot/scada-asset/pages'
export const readPage = (code: string) =>
  request.get<PageRelease>({ url: `${base}/${encodeURIComponent(code)}` })
export const pageHistory = (code: string) =>
  request.get<PageSummary[]>({
    url: `${base}/${encodeURIComponent(code)}/history`
  })
export const publishPage = (data: {
  code: string
  name: string
  screenCode: string
  expectedStateRevision: string
  expectedRevision: string
}) => request.post<PageRelease>({ url: base, data })
export const rollbackPage = (code: string, revision: string, expectedRevision: string) =>
  request.post<PageRelease>({
    url: `${base}/${encodeURIComponent(code)}/rollback`,
    data: { revision, expectedRevision }
  })

/** 直接向现有运行器提供发布快照，不替换全局存储端口，也不再补取资产全集。 */
export function pageViewState(page: PageRelease): ScadaViewState {
  const screen = page.assets.find(
    (asset) => asset.kind === 'SCREEN' && asset.code === page.screenCode
  )
  const document = screen?.content.scadaDrawing as DrawingScene | undefined
  if (!document) {
    throw new Error('已发布页面缺少图纸')
  }
  return {
    views: [],
    viewId: page.screenCode,
    revision: page.stateRevision,
    assets: page.assets,
    document
  }
}
