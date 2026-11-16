import request from '@scada-host/host/request.ts'
import type { FlowDocument } from '@scada-kernel/flow/flow-graph.mjs'

// 流程编排的宿主适配层：把租户内的流程资产接口包装成 FlowEditor 需要的窄接口。
// 流程归属当前租户，与画面/大屏/变量共用同一套资产存储与并发修订，
// 执行由后端 JVM 完成，不再依赖 Node-RED sidecar。
// 编辑器只消费语义方法，不直接依赖 axios 与后端路径。

interface FlowSummary {
  id: string
  code: string
  name: string
  revision: string
  nodeCount: number
}

interface ArchivedFlow {
  id: string
  code: string
  name: string
  revision: string
}

interface ScadaAssetState {
  revision: string
  assets: Array<{ id: string; code: string; name: string; kind: string; revision: string; content: FlowDocument }>
}

interface FlowRunResult {
  state: string
  outputs: Record<string, unknown>
  logs: Array<{ nodeId: string; level: string; message: string }>
}

/** 流程资产接口：与 lib/biz/iot 的 IotScadaAssetController /flows 对齐。 */
export const flowApi = {
  async list(): Promise<FlowSummary[]> {
    return request.get<FlowSummary[]>({ url: '/iot/scada-asset/flows' })
  },

  async get(code: string): Promise<{
    id: string
    code: string
    name: string
    revision: string
    content: FlowDocument
  }> {
    return request.get({
      url: `/iot/scada-asset/flows/${encodeURIComponent(code)}`
    })
  },

  async save(payload: {
    id?: string
    code: string
    name: string
    revision: string
    document: FlowDocument
  }): Promise<{ id: string; revision: string }> {
    const state = await request.put<ScadaAssetState>({
      url: '/iot/scada-asset/resource',
      data: {
        ...(payload.id ? { id: payload.id } : {}),
        expectedRevision: payload.revision,
        code: payload.code,
        name: payload.name,
        kind: 'FLOW',
        content: payload.document
      }
    })
    const saved = state.assets.find((asset) => asset.kind === 'FLOW' && asset.code === payload.code)
    if (!saved) throw new Error(`流程保存后未返回资产：${payload.code}`)
    return { id: saved.id, revision: saved.revision }
  },

  async archive(id: string, revision: string): Promise<void> {
    await request.post({
      url: '/iot/scada-asset/delete-resource',
      data: { id, expectedRevision: revision }
    })
  },

  archived(page: number): Promise<{ list: ArchivedFlow[]; total: number | string }> {
    return request.get({
      url: '/iot/scada-asset/archived',
      params: { kind: 'FLOW', pageNo: page, pageSize: 20 }
    })
  },

  async restore(id: string, revision: string): Promise<{
    id: string
    code: string
    name: string
    revision: string
    content: FlowDocument
  }> {
    const state = await request.post<ScadaAssetState>({
      url: '/iot/scada-asset/restore-resource',
      data: { id, expectedRevision: revision }
    })
    const restored = state.assets.find((asset) => asset.id === id && asset.kind === 'FLOW')
    if (!restored) throw new Error('流程恢复后未返回资产')
    return restored
  },

  run(code: string, input: Record<string, unknown>): Promise<FlowRunResult> {
    return request.post({
      url: `/iot/scada-asset/flows/${encodeURIComponent(code)}/run`,
      data: { input }
    })
  }
}
