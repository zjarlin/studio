import type { SliderChallenge } from '../shared/index.js'

/** 题目只在弹窗内存中有效，不生成可传输的证明。 */
export function newChallenge(lifetime?: AbortSignal): SliderChallenge {
    const [x, y] = crypto.getRandomValues(new Uint32Array(2))
    const target = 84 + x % 181
    const expiresAt = Date.now() + 120_000
    let consumed = false
    return {
        target,
        height: 22 + y % 46,
        check(offset) {
            if (consumed || lifetime?.aborted || Date.now() >= expiresAt) {
                return 'expired'
            }
            consumed = true
            return Number.isFinite(offset) && Math.abs(offset - target) <= 4 ? 'matched' : 'missed'
        },
    }
}
