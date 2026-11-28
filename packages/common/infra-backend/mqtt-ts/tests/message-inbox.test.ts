import { describe, expect, test } from 'bun:test'
import { MessageInbox, type MessageFrame } from '../shared/message-inbox.ts'

function frame(topic: string, receivedAt: number, retained = false): MessageFrame {
  return { topic, receivedAt, retained, payload: new Uint8Array([1]) }
}

describe('MessageInbox.waitFor 写回执', () => {
  test('收到发布之后的新帧立即返回', async () => {
    const inbox = new MessageInbox()
    const waiting = inbox.waitFor('device/ack', 100, 1_000)
    inbox.accept(frame('device/ack', 101))
    expect((await waiting)?.receivedAt).toBe(101)
  })

  test('retained 帧不算回执，后续新帧才算', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('device/ack', 50, true))
    const waiting = inbox.waitFor('device/ack', 100, 1_000)
    inbox.accept(frame('device/ack', 110, true))
    inbox.accept(frame('device/ack', 120))
    expect((await waiting)?.receivedAt).toBe(120)
  })

  test('发布前到达的旧帧不算回执', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('device/ack', 99))
    const waiting = inbox.waitFor('device/ack', 100, 20)
    expect(await waiting).toBeUndefined()
  })

  test('超时返回 undefined', async () => {
    const inbox = new MessageInbox()
    expect(await inbox.waitFor('device/ack', Date.now(), 10)).toBeUndefined()
  })

  test('连接终止/清空会唤醒所有等待者，不留定时器', async () => {
    const inbox = new MessageInbox()
    const first = inbox.waitFor('device/ack/a', Date.now(), 5_000)
    const second = inbox.waitFor('device/ack/b', Date.now(), 5_000)
    inbox.clear()
    expect(await first).toBeUndefined()
    expect(await second).toBeUndefined()
  })

  test('多个等待者按主题分别命中', async () => {
    const inbox = new MessageInbox()
    const a = inbox.waitFor('device/ack/a', 100, 1_000)
    const b = inbox.waitFor('device/ack/b', 100, 1_000)
    inbox.accept(frame('device/ack/b', 150))
    expect(await b).toBeDefined()
    inbox.accept(frame('device/ack/a', 160))
    expect(await a).toBeDefined()
  })

  test('零超时不做等待', async () => {
    const inbox = new MessageInbox()
    expect(await inbox.waitFor('device/ack', 0, 0)).toBeUndefined()
  })
})
