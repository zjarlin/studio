import { describe, expect, test } from 'bun:test'
import { MessageInbox, type MessageFrame } from '../../shared/mqtt/message-inbox.ts'

function frame(topic: string, receivedAt: number, retained = false): MessageFrame {
  return { topic, receivedAt, retained, payload: new Uint8Array([1]) }
}

describe('MessageInbox.waitFor 写回执', () => {
  test('收到边界之后的新帧立即返回', async () => {
    const inbox = new MessageInbox()
    const waiting = inbox.waitFor(inbox.position('device/ack'), 1_000)
    inbox.accept(frame('device/ack', 101))
    expect((await waiting)?.receivedAt).toBe(101)
  })

  test('retained 帧不算回执，后续新帧才算', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('device/ack', 50, true))
    const waiting = inbox.waitFor(inbox.position('device/ack'), 1_000)
    inbox.accept(frame('device/ack', 110, true))
    inbox.accept(frame('device/ack', 120))
    expect((await waiting)?.receivedAt).toBe(120)
  })

  test('边界之前到达的旧帧不算回执', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('device/ack', 99))
    const waiting = inbox.waitFor(inbox.position('device/ack'), 20)
    expect(await waiting).toBeUndefined()
  })

  test('同一 receivedAt 的新帧仍按帧序号识别，旧帧不会冒充回执', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('device/ack', 100))
    const position = inbox.position('device/ack')
    const waiting = inbox.waitFor(position, 1_000)
    // 接收时间和旧帧完全相同，唯一区别是它在 position 之后进入 inbox。
    inbox.accept(frame('device/ack', 100))
    expect((await waiting)?.receivedAt).toBe(100)
  })

  test('超时返回 undefined', async () => {
    const inbox = new MessageInbox()
    expect(await inbox.waitFor(inbox.position('device/ack'), 10)).toBeUndefined()
  })

  test('连接终止/清空会唤醒所有等待者，不留定时器', async () => {
    const inbox = new MessageInbox()
    const first = inbox.waitFor(inbox.position('device/ack/a'), 5_000)
    const second = inbox.waitFor(inbox.position('device/ack/b'), 5_000)
    inbox.clear()
    expect(await first).toBeUndefined()
    expect(await second).toBeUndefined()
  })

  test('多个等待者按主题分别命中', async () => {
    const inbox = new MessageInbox()
    const a = inbox.waitFor(inbox.position('device/ack/a'), 1_000)
    const b = inbox.waitFor(inbox.position('device/ack/b'), 1_000)
    inbox.accept(frame('device/ack/b', 150))
    expect(await b).toBeDefined()
    inbox.accept(frame('device/ack/a', 160))
    expect(await a).toBeDefined()
  })

  test('零超时不做等待', async () => {
    const inbox = new MessageInbox()
    expect(await inbox.waitFor(inbox.position('device/ack'), 0)).toBeUndefined()
  })
})
