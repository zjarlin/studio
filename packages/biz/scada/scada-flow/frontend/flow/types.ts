/**
 * 流程画布与编辑器的对外形状。
 *
 * `FlowApi` 是宿主注入的数据端口（列表 / 读写 / 归档 / 运行），`FlowSummary`、
 * `FlowAsset`、`ArchivedFlow` 是它的载荷；它们同时被组态工作台的 HTTP 实现使用，
 * 所以必须放在 import 关系的上游，而不是留在编辑器的 `<script setup>` 里各写一份。
 */

/** 流程摘要：调色板与列表只需要编号、名称与版本。 */
export interface FlowSummary {
    id: string
    code: string
    name: string
    revision: string
    nodeCount: number
}

/** 归档快照：同一份流程的某个历史版本。 */
export interface ArchivedFlow {
    id: string
    code: string
    name: string
    revision: string
}

/** 流程资产：摘要 + 文档正文。 */
export interface FlowAsset {
    id: string
    code: string
    name: string
    revision: string
    content: import('@scada-kernel/flow/flow-graph.mjs').FlowDocument
}

/**
 * 流程数据端口。
 *
 * 编辑器只依赖这个接口：宿主的 HTTP 实现、演示数据桩、Electron sidecar 都是
 * 同一个接口的不同 provider，编辑器一行不改。
 */
export interface FlowApi {
    list(): Promise<FlowSummary[]>
    get(code: string): Promise<FlowAsset>
    save(payload: {
        id?: string
        code: string
        name: string
        revision: string
        document: import('@scada-kernel/flow/flow-graph.mjs').FlowDocument
    }): Promise<{ id: string; revision: string }>
    archive(id: string, revision: string): Promise<void>
    archived(page: number): Promise<{ list: ArchivedFlow[]; total: number | string }>
    restore(id: string, revision: string): Promise<FlowAsset>
    run(code: string, input: Record<string, unknown>): Promise<{ outputs?: Record<string, unknown> }>
}
