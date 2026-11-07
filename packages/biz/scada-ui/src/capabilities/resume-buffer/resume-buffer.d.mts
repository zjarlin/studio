// 断点续传缓冲（白皮书 §5.4.3）的公开契约。

export interface ResumeRecord {
  seq: number
  sampledAt: string
  key: string
  value?: unknown
  quality?: string
}

export interface ResumeBufferStatus {
  ackSeq: number
  pending: number
  droppedCount: number
  droppedRanges: { start: number; end: number }[]
  nextGap: number | null
}

export interface ResumeBuffer {
  stage(record: ResumeRecord): { staged: boolean; reason: string }
  replay(limit?: number): ResumeRecord[]
  acknowledge(seq: number): { ackSeq: number; remaining: number; gapAt: number | null }
  status(): ResumeBufferStatus
}

export function createResumeBuffer(options?: { capacity?: number; ackSeq?: number }): ResumeBuffer
export function summarizeRanges(seqs: number[]): { start: number; end: number }[]
export function nextGap(pending: ResumeRecord[], ackSeq: number): number | null
export function mergeResumed(replayed: ResumeRecord[], live: ResumeRecord[], options?: { epsilon?: number }): ResumeRecord[]
