import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { inject, Single } from '@zjarlin/cordis-ext/shared'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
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

export interface PageTarget {
    code: string
    name: string
    revision: string
    screenCode: string
}

export interface PageResolution {
    status: 'RESOLVED' | 'UNAVAILABLE' | 'AMBIGUOUS'
    target?: PageTarget
}

const base = '/iot/scada-asset/pages'

@Single()
export class ScadaPublishedPageService {
    constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {}

    readPage(code: string) {
        return this.request.get<PageRelease>({ url: `${base}/${encodeURIComponent(code)}` })
    }

    pageHistory(code: string) {
        return this.request.get<PageSummary[]>({
            url: `${base}/${encodeURIComponent(code)}/history`
        })
    }

    /** 图纸跳转只取可打开的唯一发布页；不存在和无权限都是 UNAVAILABLE。 */
    resolvePage(screen: string) {
        return this.request.get<PageResolution>({ url: `${base}/resolve`, params: { screen } })
    }

    publishPage(data: {
        code: string
        name: string
        screenCode: string
        expectedStateRevision: string
        expectedRevision: string
    }) {
        return this.request.post<PageRelease>({ url: base, data })
    }

    rollbackPage(code: string, revision: string, expectedRevision: string) {
        return this.request.post<PageRelease>({
            url: `${base}/${encodeURIComponent(code)}/rollback`,
            data: { revision, expectedRevision }
        })
    }
}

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
