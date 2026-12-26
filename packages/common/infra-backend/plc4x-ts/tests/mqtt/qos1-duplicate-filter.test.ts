import { describe, expect, test } from 'bun:test'
import { Qos1DuplicateFilter } from '../../backend/mqtt/mqtt-qos1-duplicate-filter.ts'

const payload = new TextEncoder().encode('{"alarm":"high"}')

describe('QoS 1 入站重传过滤', () => {
  test('首次报文即使带 DUP 也接收，同指纹的 DUP 重传被丢弃', () => {
    const filter = new Qos1DuplicateFilter()
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: true, messageId: 7 })).toBe(true)
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: true, messageId: 7 })).toBe(false)
  })

  test('报文号复用但 DUP=false 仍接收，载荷变化后的 DUP 也接收', () => {
    const filter = new Qos1DuplicateFilter()
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: false, messageId: 7 })).toBe(true)
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: false, messageId: 7 })).toBe(true)

    const changed = new TextEncoder().encode('{"alarm":"low"}')
    expect(filter.accept('plant/a/alarm', changed, { qos: 1, dup: true, messageId: 7 })).toBe(true)
  })

  test('主题不同或 QoS 不是 1 时不被折叠', () => {
    const filter = new Qos1DuplicateFilter()
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: false, messageId: 7 })).toBe(true)
    expect(filter.accept('plant/b/alarm', payload, { qos: 1, dup: true, messageId: 7 })).toBe(true)
    expect(filter.accept('plant/a/alarm', payload, { qos: 0, dup: true, messageId: 7 })).toBe(true)
    expect(filter.accept('plant/a/alarm', payload, { qos: 2, dup: true, messageId: 7 })).toBe(true)
  })

  test('TTL 之后同一报文号可以重新接收', () => {
    const filter = new Qos1DuplicateFilter({ ttlMillis: 100 })
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: false, messageId: 7 }, 1_000)).toBe(true)
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: true, messageId: 7 }, 1_099)).toBe(false)
    expect(filter.accept('plant/a/alarm', payload, { qos: 1, dup: true, messageId: 7 }, 1_100)).toBe(true)
  })

  test('容量上限淘汰最旧指纹，缓存保持有界', () => {
    const filter = new Qos1DuplicateFilter({ capacity: 2 })
    const first = new TextEncoder().encode('1')
    const second = new TextEncoder().encode('2')
    const third = new TextEncoder().encode('3')
    filter.accept('topic', first, { qos: 1, dup: false, messageId: 1 }, 1)
    filter.accept('topic', second, { qos: 1, dup: false, messageId: 2 }, 2)
    filter.accept('topic', third, { qos: 1, dup: false, messageId: 3 }, 3)
    // 第一项已淘汰，因此同一 DUP 会被当作首次到达。
    expect(filter.accept('topic', first, { qos: 1, dup: true, messageId: 1 }, 4)).toBe(true)
    expect(filter.accept('topic', third, { qos: 1, dup: true, messageId: 3 }, 5)).toBe(false)
  })
})
