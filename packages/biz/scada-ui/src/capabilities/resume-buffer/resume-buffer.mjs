// 断点续传缓冲（白皮书 §5.4.3）：数据提供端在网络故障或采集端宕机期间暂存历史数据，
// 故障修复后自动恢复到采集端。内核只做暂存、断点与去重，不接触 DOM、网络与后端。

/**
 * 一条待续传的历史记录。seq 是提供端单调递增的连续性序号，采集端据此判定断点与去重。
 * @param record { seq, sampledAt, key, value, quality? }
 */
function normalize(record) {
  const seq = Number(record?.seq)
  if (!Number.isInteger(seq) || seq < 0) throw new Error(`续传记录序号必须是非负整数：${record?.seq}`)
  return {
    seq,
    sampledAt: requireText(record?.sampledAt, '续传记录缺少采样时间'),
    key: requireText(record?.key, '续传记录缺少变量'),
    value: record?.value ?? null,
    quality: record?.quality ?? 'OK'
  }
}

/**
 * 创建续传缓冲。
 * @param options capacity  暂存上限；超出时丢弃最旧记录并累计丢失区间（水位限制）。
 * @param options ackSeq    采集端已确认的最大序号（续传起点）；默认 -1 表示尚未确认。
 */
export function createResumeBuffer(options = {}) {
  const capacity = Number(options.capacity ?? 100000)
  if (!Number.isInteger(capacity) || capacity <= 0) throw new Error('续传缓冲容量必须是正整数')
  const pending = []
  // 采集端已确认的最大连续序号；断点从这里之后开始。
  let ackSeq = Number.isInteger(options.ackSeq) ? options.ackSeq : -1
  // 已丢弃序号区间（容量溢出导致），供上层告警，不作为续传内容。
  const dropped = []
  let droppedCount = 0

  const accepted = () => new Set(pending.map((record) => record.seq))

  return {
    /** 提供端暂存一条历史记录；序号已确认或重复的直接忽略（幂等）。 */
    stage(record) {
      const item = normalize(record)
      if (item.seq <= ackSeq || accepted().has(item.seq)) return { staged: false, reason: 'duplicate' }
      pending.push(item)
      if (pending.length > capacity) {
        const overflow = pending.splice(0, pending.length - capacity)
        dropped.push(...overflow.map((entry) => entry.seq))
        droppedCount += overflow.length
      }
      return { staged: true, reason: '' }
    },

    /** 采集端恢复后按序号升序取回待续传记录（不超过 limit 条）。 */
    replay(limit = Number.MAX_SAFE_INTEGER) {
      return pending.slice(0, limit).map((record) => ({ ...record }))
    },

    /**
     * 采集端确认到某序号：移除已确认记录并推进断点。
     * 只确认连续段——若中间有缺口，缺口之前的记录才会被清除，避免把断点推过缺口造成丢数。
     */
    acknowledge(seq) {
      const target = Number(seq)
      if (!Number.isInteger(target)) throw new Error(`确认序号必须为整数：${seq}`)
      // 从当前断点起，逐条确认连续序号；一旦遇到缺口即停止。
      let next = ackSeq + 1
      const removable = new Set()
      const bySeq = new Map(pending.map((record) => [record.seq, record]))
      while (next <= target && bySeq.has(next)) {
        removable.add(next)
        next += 1
      }
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        if (removable.has(pending[index].seq)) pending.splice(index, 1)
      }
      ackSeq = Math.max(ackSeq, next - 1)
      return { ackSeq, remaining: pending.length, gapAt: next <= target ? next : null }
    },

    /** 当前状态：断点、待续传数量、丢弃区间与缺口。 */
    status() {
      return {
        ackSeq,
        pending: pending.length,
        droppedCount,
        droppedRanges: summarizeRanges(dropped),
        nextGap: nextGap(pending, ackSeq)
      }
    }
  }
}

/** 把序号列表压缩为连续区间 [start,end]，便于上报。 */
export function summarizeRanges(seqs) {
  const sorted = [...new Set(seqs)].sort((left, right) => left - right)
  const ranges = []
  for (const seq of sorted) {
    const last = ranges[ranges.length - 1]
    if (last && seq === last.end + 1) last.end = seq
    else ranges.push({ start: seq, end: seq })
  }
  return ranges
}

/**
 * 计算断点之后的第一个缺口：用于判断续传是否连续。
 * ackSeq 之后应当依次出现 ackSeq+1、ackSeq+2…，首个缺失序号即为缺口。
 */
export function nextGap(pending, ackSeq) {
  const present = new Set(pending.map((record) => record.seq))
  let expected = ackSeq + 1
  while (present.has(expected)) expected += 1
  return present.size === 0 && expected === ackSeq + 1 ? null : expected
}

/**
 * 合并断线期间的续传记录与故障后的实时记录，按采样时间排序并去重（同一变量同一时刻只留一条）。
 * 用于采集端把恢复后的历史补齐到时间轴上。
 */
export function mergeResumed(replayed, live, options = {}) {
  const seen = new Set()
  const merged = []
  const epsilon = options.epsilon ?? 0
  const timeline = [...(replayed ?? []), ...(live ?? [])].sort((left, right) => {
    const leftTime = Date.parse(left.sampledAt)
    const rightTime = Date.parse(right.sampledAt)
    if (leftTime !== rightTime) return leftTime - rightTime
    return Number(left.seq) - Number(right.seq)
  })
  for (const record of timeline) {
    const time = Date.parse(record.sampledAt)
    const key = `${record.key}@${Math.floor((Number.isFinite(time) ? time : 0) / (epsilon || 1))}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(record)
  }
  return merged
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
