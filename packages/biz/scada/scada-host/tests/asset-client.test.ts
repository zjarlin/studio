import { describe, expect, test } from 'bun:test'
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { createAssetViewStore } from '../frontend/workspace/asset-client'

/**
 * 画面删除的回归用例。
 *
 * `POST /delete-resource` 只归档非画面资产；对 `kind=SCREEN` 它按设计回
 * `404 资产不存在`。画面删除必须走 `PUT /drawings` 的整批替换，并顺手把布局里
 * 对这张画面的 `start` / `views` / `navigation.items` 引用摘掉。旧实现调错端点，
 * 症状是用户点「删除画面」后看到红色的「资产不存在」，画面却还在树里。
 */

interface ScreenAsset {
  id: string
  code: string
  name: string
  kind: 'SCREEN'
  revision: string
  content: Record<string, unknown>
}

function screen(id: string, name: string): ScreenAsset {
  return {
    id,
    code: `v_${id}`,
    name,
    kind: 'SCREEN',
    revision: '1',
    content: {
      id: `v_${id}`,
      name,
      profile: { width: 1440, height: 900 },
      scadaDrawing: { version: 1, width: 1440, height: 900, nodes: [], shapes: [] }
    }
  }
}

describe('asset-client 删除画面', () => {
  test('走 PUT /drawings 整批替换，不再调用 POST /delete-resource', async () => {
    const state = {
      initialized: true,
      revision: '7',
      assets: [screen('a', 'A'), screen('b', 'B')],
      layout: {
        start: 'v_a',
        views: [
          { id: 'v_a', name: 'A', editor: 'drawing' },
          { id: 'v_b', name: 'B', editor: 'drawing' }
        ],
        navigation: {
          mode: 'over',
          type: 'inline',
          items: [{ view: 'v_a' }, { view: 'v_b' }]
        }
      }
    }
    const calls: string[] = []
    let saved: { expectedRevision: string; views: Record<string, unknown>[]; layout: Record<string, unknown> } | undefined

    const request = {
      async get() {
        calls.push('GET /state')
        return state
      },
      async post() {
        throw new Error('删除画面不应再调用 POST /iot/scada-asset/delete-resource')
      },
      async put(options: { url: string; data?: unknown }) {
        calls.push(`PUT ${options.url}`)
        saved = options.data as typeof saved
        const kept = state.assets.filter((asset) => asset.code !== 'v_a')
        return { ...state, revision: '8', assets: kept, layout: saved?.layout ?? {} }
      },
      async delete() {
        throw new Error('unexpected DELETE')
      }
    } as unknown as RequestClient

    const restore = installServiceResolver(createStaticResolver([[EDEN_CLIENT, request]]))
    try {
      const result = await createAssetViewStore(request).scadaViews({ action: 'delete', id: 'v_a' })

      expect(calls).toEqual(['GET /state', 'PUT /iot/scada-asset/drawings'])
      expect(saved?.expectedRevision).toBe('7')
      expect(saved?.views.map((view) => view.id)).toEqual(['v_b'])
      expect(saved?.layout.start).toBe('')
      expect((saved?.layout.views as { id: string }[]).map((view) => view.id)).toEqual(['v_b'])
      expect(
        ((saved?.layout.navigation as { items: { view: string }[] }).items).map((item) => item.view)
      ).toEqual(['v_b'])
      expect(result.views.map((view) => view.id)).toEqual(['v_b'])
      expect(result.startViewId).toBe('')
      expect(result.assets?.map((asset) => asset.code)).toEqual(['v_b'])
    } finally {
      restore()
    }
  })
})
