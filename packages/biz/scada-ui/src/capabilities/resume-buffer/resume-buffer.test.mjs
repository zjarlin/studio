import assert from 'node:assert/strict'
import test from 'node:test'
import { createResumeBuffer, mergeResumed, nextGap, summarizeRanges } from './resume-buffer.mjs'

// 白皮书 §5.4.3 断点续传：提供端暂存断线期间的历史数据，故障修复后自动恢复到采集端。

const rec = (seq, at, key = 'temp', value = seq) => ({ seq, sampledAt: at, key, value })

test('stage 暂存记录，duplicate/已确认序号被幂等忽略', () => {
  const buffer = createResumeBuffer()
  assert.equal(buffer.stage(rec(0, '2026-10-09T00:00:00Z')).staged, true)
  assert.deepEqual(buffer.stage(rec(0, '2026-10-09T00:00:00Z')), { staged: false, reason: 'duplicate' })
  assert.equal(buffer.status().pending, 1)
})

test('stage 校验序号与必填字段', () => {
  const buffer = createResumeBuffer()
  assert.throws(() => buffer.stage({ seq: -1, sampledAt: 't', key: 'k' }), /非负整数/)
  assert.throws(() => buffer.stage({ seq: 1, key: 'k' }), /缺少采样时间/)
  assert.throws(() => buffer.stage({ seq: 1, sampledAt: 't' }), /缺少变量/)
})

test('replay 按序号升序取回，limit 生效', () => {
  const buffer = createResumeBuffer()
  ;[rec(0, 't0'), rec(1, 't1'), rec(2, 't2')].forEach((item) => buffer.stage(item))
  assert.deepEqual(buffer.replay().map((item) => item.seq), [0, 1, 2])
  assert.deepEqual(buffer.replay(2).map((item) => item.seq), [0, 1])
})

test('acknowledge 推进断点并移除已确认记录', () => {
  const buffer = createResumeBuffer()
  ;[rec(0, 't0'), rec(1, 't1'), rec(2, 't2'), rec(3, 't3')].forEach((item) => buffer.stage(item))
  const result = buffer.acknowledge(2)
  assert.equal(result.ackSeq, 2)
  assert.equal(result.remaining, 1)
  assert.equal(result.gapAt, null)
  assert.deepEqual(buffer.replay().map((item) => item.seq), [3])
  assert.equal(buffer.status().ackSeq, 2)
})

test('acknowledge 遇缺口只确认连续段，不把断点推过缺口', () => {
  const buffer = createResumeBuffer()
  ;[rec(0, 't0'), rec(1, 't1'), rec(3, 't3')].forEach((item) => buffer.stage(item))
  const result = buffer.acknowledge(3)
  // 缺 2，所以只能确认到 1，并报告缺口位置。
  assert.equal(result.ackSeq, 1)
  assert.equal(result.gapAt, 2)
  assert.deepEqual(buffer.replay().map((item) => item.seq), [3])
})

test('容量溢出丢弃最旧记录并累计丢失区间', () => {
  const buffer = createResumeBuffer({ capacity: 3 })
  ;[0, 1, 2, 3, 4].forEach((seq) => buffer.stage(rec(seq, `t${seq}`)))
  const status = buffer.status()
  assert.equal(status.pending, 3)
  assert.equal(status.droppedCount, 2)
  assert.deepEqual(status.droppedRanges, [{ start: 0, end: 1 }])
  assert.deepEqual(buffer.replay().map((item) => item.seq), [2, 3, 4])
})

test('ackSeq 起点：已确认序号不会被再次暂存', () => {
  const buffer = createResumeBuffer({ ackSeq: 5 })
  assert.equal(buffer.stage(rec(5, 't5')).staged, false)
  assert.equal(buffer.stage(rec(6, 't6')).staged, true)
  assert.equal(buffer.status().ackSeq, 5)
})

test('summarizeRanges 把序号压缩为连续区间', () => {
  assert.deepEqual(summarizeRanges([0, 1, 2, 5, 6, 9]), [
    { start: 0, end: 2 },
    { start: 5, end: 6 },
    { start: 9, end: 9 }
  ])
  assert.deepEqual(summarizeRanges([]), [])
})

test('nextGap 计算断点后的首个缺口', () => {
  assert.equal(nextGap([rec(1, 't1'), rec(2, 't2')], 0), 3)
  assert.equal(nextGap([rec(2, 't2')], 0), 1)
  assert.equal(nextGap([], -1), null)
})

test('mergeResumed 按采样时间排序并去重（同变量同时刻只留一条）', () => {
  const replayed = [rec(0, '2026-10-09T00:00:00Z', 'temp', 10), rec(1, '2026-10-09T00:01:00Z', 'temp', 11)]
  const live = [rec(2, '2026-10-09T00:02:00Z', 'temp', 12), rec(1, '2026-10-09T00:01:00Z', 'temp', 999)]
  const merged = mergeResumed(replayed, live)
  assert.deepEqual(
    merged.map((item) => item.value),
    [10, 11, 12]
  )
})

test('mergeResumed 保留不同变量的同时刻记录', () => {
  const merged = mergeResumed(
    [rec(0, '2026-10-09T00:00:00Z', 'temp', 10)],
    [rec(1, '2026-10-09T00:00:00Z', 'pressure', 20)]
  )
  assert.equal(merged.length, 2)
})

test('综合场景：断线暂存 → 恢复续传 → 确认断点 → 合并时间轴', () => {
  // 断点停在 9：序号 0..9 此前已续传完成，断线期间从 10 继续暂存。
  const buffer = createResumeBuffer({ capacity: 10, ackSeq: 9 })
  // 断线期间提供端持续暂存。
  ;[10, 11, 12, 13].forEach((seq) => buffer.stage(rec(seq, `2026-10-09T00:0${seq - 10}:00Z`)))
  assert.equal(buffer.status().pending, 4)
  // 恢复后取回并确认到最新。
  const replayed = buffer.replay()
  assert.deepEqual(replayed.map((item) => item.seq), [10, 11, 12, 13])
  const ack = buffer.acknowledge(13)
  assert.equal(ack.ackSeq, 13)
  assert.equal(buffer.status().pending, 0)
  // 故障后的实时记录与续传记录在同一条时间轴上。
  const live = [rec(14, '2026-10-09T00:04:00Z', 'temp', 99)]
  const merged = mergeResumed(replayed, live)
  assert.deepEqual(merged.map((item) => item.seq), [10, 11, 12, 13, 14])
})
