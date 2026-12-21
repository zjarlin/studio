import { describe, expect, test } from 'bun:test'
import { JobRuntime, MemoryJobStore } from '../backend/index.ts'
import type { JobSnapshot } from '../shared/contract.ts'

async function waitFor(
  read: () => Promise<JobSnapshot | null>,
  predicate: (job: JobSnapshot | null) => boolean,
  timeoutMs = 2000
): Promise<JobSnapshot> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const job = await read()
    if (job && predicate(job)) return job
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('等待任务状态超时')
}

function runtimeOf(events: string[] = []): JobRuntime {
  return new JobRuntime(new MemoryJobStore(), {
    onLifecycle: ({ event }) => {
      events.push(event)
    },
  })
}

describe('JobRuntime', () => {
  test('阶段进度、日志、结果与生命周期事件', async () => {
    const events: string[] = []
    const runtime = runtimeOf(events)
    runtime.register({
      kind: 'demo',
      stages: [
        { key: 'read', title: '读取' },
        { key: 'write', title: '写入' },
      ],
      async run(_input, context) {
        await context.progress('read', 40, '读取中')
        await context.done('read')
        await context.log('info', '进入写入')
        await context.progress('write', 70, '写入中')
        await context.done('write', '写入完成')
        return { ok: true }
      },
    })
    const created = await runtime.create({
      kind: 'demo',
      title: '演示任务',
      owner: 'test',
      tenant: 't1',
      user: 'u1',
    })
    expect(created.status).toBe('queued')
    expect(created.percent).toBe(0)
    const finished = await waitFor(() => runtime.get('t1', created.id), (job) => job?.status === 'succeeded')
    expect(finished.percent).toBe(100)
    expect(finished.stages.map((stage) => stage.status)).toEqual(['succeeded', 'succeeded'])
    expect(finished.logs).toHaveLength(1)
    expect(finished.logs[0]?.message).toBe('进入写入')
    expect(finished.result).toEqual({ ok: true })
    expect(events).toEqual(['created', 'started', 'succeeded'])
  })

  test('大体积输入单独存放，不进快照', async () => {
    const runtime = runtimeOf()
    runtime.register({
      kind: 'input',
      async run(input, context) {
        await context.done('run')
        return input?.length ?? 0
      },
    })
    const created = await runtime.create({
      kind: 'input',
      title: '输入任务',
      owner: 'test',
      tenant: 't1',
      user: 'u1',
      input: 'x'.repeat(1024),
    })
    expect(created.hasInput).toBe(true)
    expect(JSON.stringify(created)).not.toContain('x'.repeat(64))
    const finished = await waitFor(() => runtime.get('t1', created.id), (job) => job?.status === 'succeeded')
    expect(finished.result).toBe(1024)
  })

  test('失败保留错误与失败阶段', async () => {
    const runtime = runtimeOf()
    runtime.register({
      kind: 'fail',
      stages: [
        { key: 'one', title: '第一步' },
        { key: 'two', title: '第二步' },
      ],
      async run(_input, context) {
        await context.done('one')
        throw new Error('boom')
      },
    })
    const created = await runtime.create({ kind: 'fail', title: '失败任务', owner: 'test', tenant: 't1', user: 'u1' })
    const failed = await waitFor(() => runtime.get('t1', created.id), (job) => job?.status === 'failed')
    expect(failed.error?.message).toBe('boom')
    expect(failed.stages[0]?.status).toBe('succeeded')
    expect(failed.stages[1]?.status).toBe('skipped')
  })

  test('运行中的任务可取消', async () => {
    const runtime = runtimeOf()
    runtime.register({
      kind: 'slow',
      async run(_input, context) {
        await new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
        return 'never'
      },
    })
    const created = await runtime.create({ kind: 'slow', title: '慢任务', owner: 'test', tenant: 't1', user: 'u1' })
    await waitFor(() => runtime.get('t1', created.id), (job) => job?.status === 'running')
    expect(await runtime.cancel('t1', created.id)).toBe(true)
    const cancelled = await waitFor(() => runtime.get('t1', created.id), (job) => job?.status === 'cancelled')
    expect(cancelled.message).toBe('已取消')
  })

  test('指标按状态与类型统计', async () => {
    const runtime = runtimeOf()
    runtime.register({ kind: 'ok', async run(_input, context) { await context.done('run'); return true } })
    const first = await runtime.create({ kind: 'ok', title: '一', owner: 'test', tenant: 't1', user: 'u1' })
    await waitFor(() => runtime.get('t1', first.id), (job) => job?.status === 'succeeded')
    const metrics = await runtime.metrics('t1')
    expect(metrics.total).toBe(1)
    expect(metrics.succeeded).toBe(1)
    expect(metrics.byKind.ok).toBe(1)
  })
})
