import { expect, test } from 'bun:test'
import { planMigration, type PlanInput } from '../plan.ts'

/**
 * 计划层只做「形状与守恒」：ID 保留、状态/类型越界即报、缺父行则跳过并记账。
 * 落库与解密另有用例（`envelope.test.ts` + 真库 dry-run）。
 */
const space = { id: 'old-space', title: '个人记忆', personal_owner: 'u-old', created_by: 'u-old' }

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    spaces: [space],
    nodes: [
      { id: 'a'.repeat(32), title: '第一条', kind: 'NOTE', content: '正文', url: '', tags: [], version: 1, updated_at: 10 },
    ],
    ownership: [{ node_id: 'a'.repeat(32), space_id: 'old-space', created_by: 'u-old', author_type: 'human' }],
    sources: [],
    secrets: [],
    tasks: [],
    revisions: [],
    edges: [],
    evidence: [],
    ...overrides,
  }
}

const options = { spaceOf: () => 'target-space', actorOf: () => '1' }

test('ID 全部保留，空间与用户按映射替换', () => {
  const plan = planMigration(input(), options)
  expect(plan.nodes[0]!.id).toBe('a'.repeat(32))
  expect(plan.ownership[0]).toEqual({
    nodeId: 'a'.repeat(32),
    spaceId: 'target-space',
    createdBy: '1',
    authorType: 'human',
  })
  expect(plan.spaceIds).toEqual(['target-space'])
})

test('来源缺同名节点时跳过并记账，不硬插', () => {
  const plan = planMigration(input({
    sources: [{
      id: 'b'.repeat(32), space_id: 'old-space', created_by: 'u-old', request_id: 'r1',
      reference: '', status: 'pending', origin: 'note', error: null, updated_at: 20,
    }],
  }), options)
  expect(plan.sources).toHaveLength(0)
  expect(plan.skipped).toEqual([
    { table: 'memory_sources', id: 'b'.repeat(32), reason: '缺少同名节点行' },
  ])
})

test('越界的状态 / 类型 / 作者直接报错，不静默降级', () => {
  expect(() => planMigration(input({
    nodes: [{ ...input().nodes[0]!, kind: 'UNKNOWN' as never }],
  }), options)).toThrow(/未知的节点类型/)
  expect(() => planMigration(input({
    ownership: [{ ...input().ownership[0]!, author_type: 'robot' }],
  }), options)).toThrow(/未知的作者类型/)
  // 孤儿归属不抛错，**跳过并记账** —— 抛错会让「409 条里 1 条脏数据」阻断整次迁移，
  // 而跳过能让其余 408 条先过去，脏数据单独人工处理。
  const orphan = planMigration(input({
    ownership: [{ ...input().ownership[0]!, node_id: 'c'.repeat(32) }],
  }), options)
  expect(orphan.ownership).toHaveLength(0)
  expect(orphan.skipped).toEqual([
    { table: 'memory_ownership', id: 'c'.repeat(32), reason: '节点不在计划里' },
  ])
})

test('待领取任务清零 attempts；其它状态保留次数', () => {
  const sources = [{
    id: 'a'.repeat(32), space_id: 'old-space', created_by: 'u-old', request_id: 'r1',
    reference: '', status: 'pending' as const, origin: 'note' as const, error: null, updated_at: 20,
  }]
  const plan = planMigration(input({
    sources,
    tasks: [
      { id: 'a'.repeat(32), space_id: 'old-space', actor_id: 'u-old', state: 'pending', attempts: 3, available_at: 1, result: null, error: null },
      { id: 'a'.repeat(32), space_id: 'old-space', actor_id: 'u-old', state: 'failed', attempts: 5, available_at: 1, result: null, error: '模型整理结果无效' },
    ],
  }), options)
  expect(plan.tasks.map((task) => task.attempts)).toEqual([0, 5])
})

test('证据要求节点与来源同时在计划里', () => {
  const sources = [{
    id: 'a'.repeat(32), space_id: 'old-space', created_by: 'u-old', request_id: 'r1',
    reference: '', status: 'complete' as const, origin: 'import' as const, error: null, updated_at: 20,
  }]
  const plan = planMigration(input({
    sources,
    evidence: [
      { node_id: 'a'.repeat(32), source_id: 'a'.repeat(32) },
      { node_id: 'a'.repeat(32), source_id: 'd'.repeat(32) },
    ],
  }), options)
  expect(plan.evidence).toHaveLength(1)
  expect(plan.skipped[0]!.table).toBe('memory_evidence')
})
