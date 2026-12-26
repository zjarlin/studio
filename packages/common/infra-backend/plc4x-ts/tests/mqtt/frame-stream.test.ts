import { describe, expect, test } from 'bun:test'
import { FrameConsumer, FRAME_QUEUE_CAPACITY, MessageInbox, topicMatches, type MessageFrame } from '../../shared/mqtt/message-inbox.ts'

/**
 * 原始帧的多消费者队列：钉住「每消费者独立、只收新帧、满队列只断自己」。
 *
 * 这些性质在共享主题场景下才显形：属性采集与推送入站订阅同一个主题时，
 * 用一个全局队列就必然互相偷帧；退订时顺手 `unsubscribe()` 会打断另一方。
 */

function frame(topic: string, payload = 'v', retained = false, receivedAt = Date.now()): MessageFrame {
  return { topic, payload: new TextEncoder().encode(payload), receivedAt, retained }
}

describe('MessageInbox 帧消费', () => {
  test('两个消费者各自收到同一帧，不互相消费', async () => {
    const inbox = new MessageInbox()
    const first = inbox.listen()
    const second = inbox.listen()
    inbox.accept(frame('a/b', 'x'))
    expect((await first.next()).payload).toEqual(new TextEncoder().encode('x'))
    expect((await second.next()).payload).toEqual(new TextEncoder().encode('x'))
    inbox.remove(first)
    inbox.remove(second)
  })

  test('监听之前的最新帧不补发，只给新帧', async () => {
    const inbox = new MessageInbox()
    inbox.accept(frame('a/b', 'old'))
    const consumer = inbox.listen()
    const pending = consumer.next()
    inbox.accept(frame('a/b', 'new'))
    expect(new TextDecoder().decode((await pending).payload)).toBe('new')
    inbox.remove(consumer)
  })

  test('retained 帧照常进入帧流', async () => {
    const inbox = new MessageInbox()
    const consumer = inbox.listen()
    inbox.accept(frame('a/b', 'kept', true))
    const received = await consumer.next()
    expect(received.retained).toBe(true)
    inbox.remove(consumer)
  })

  test('队列满只中断该消费者，其它消费者继续收', async () => {
    const inbox = new MessageInbox()
    const slow = inbox.listen()
    const fast = inbox.listen()
    // 先塞满两个队列，再让快消费者取走一帧 —— 之后每多一帧只有慢消费者会溢出。
    for (let index = 0; index < FRAME_QUEUE_CAPACITY; index += 1) {
      inbox.accept(frame('a/b', String(index)))
    }
    expect(new TextDecoder().decode((await fast.next()).payload)).toBe('0')
    inbox.accept(frame('a/b', 'overflow'))

    // 慢消费者下一条直接失败，且是「积压」而不是「已结束」。
    await expect(slow.next()).rejects.toThrow('MQTT 消费积压')
    // 快消费者仍能取到后续帧，证明中断没有串到它身上。
    expect(new TextDecoder().decode((await fast.next()).payload)).toBe('1')
    inbox.remove(slow)
    inbox.remove(fast)
  })

  test('取消一个消费者不影响另一个消费者与点位最新帧', async () => {
    const inbox = new MessageInbox()
    const first = inbox.listen()
    const second = inbox.listen()
    inbox.accept(frame('a/b', '1'))
    inbox.remove(first)
    inbox.accept(frame('a/b', '2'))
    expect(inbox.frame('a/b')?.payload).toEqual(new TextEncoder().encode('2'))
    expect(new TextDecoder().decode((await second.next()).payload)).toBe('1')
    expect(new TextDecoder().decode((await second.next()).payload)).toBe('2')
    inbox.remove(second)
  })

  test('fail() 中断全部消费者并保留错误', async () => {
    const inbox = new MessageInbox()
    const consumer = inbox.listen()
    inbox.fail(new Error('MQTT 连接已断开'))
    await expect(consumer.next()).rejects.toThrow('MQTT 连接已断开')
    expect(inbox.error?.message).toBe('MQTT 连接已断开')
  })

  test('AbortSignal 打断等待中的 next()', async () => {
    const inbox = new MessageInbox()
    const consumer = inbox.listen()
    const controller = new AbortController()
    const pending = consumer.next(controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow('MQTT 帧订阅已取消')
    inbox.remove(consumer)
  })
})

describe('FrameConsumer 队列语义', () => {
  test('队列溢出会通知会话失效，避免静默停摆', () => {
    const consumer = new FrameConsumer(['plant/alarm'])
    const failures: Error[] = []
    consumer.onOverflow((error) => { failures.push(error) })
    for (let index = 0; index < FRAME_QUEUE_CAPACITY + 1; index += 1) {
      consumer.offer(frame('plant/alarm', String(index)))
    }
    expect(failures).toHaveLength(1)
    expect(failures[0]?.message).toContain('消费积压')
  })

  test('满队列后 offer 不再保留帧', () => {
    const consumer = new FrameConsumer()
    for (let index = 0; index < FRAME_QUEUE_CAPACITY + 5; index += 1) {
      consumer.offer(frame('a/b', String(index)))
    }
    expect(consumer.error?.message).toContain('消费积压')
  })

  test('stop() 后等待者收到结束错误', async () => {
    const consumer = new FrameConsumer()
    const pending = consumer.next()
    consumer.stop()
    await expect(pending).rejects.toThrow('MQTT 帧订阅已结束')
  })
})

describe('MQTT 主题过滤器', () => {
  test('`+` 恰配一层，`#` 只允许末尾且匹配零到多层', () => {
    expect(topicMatches('plant/+/alarm', 'plant/a/alarm')).toBe(true)
    expect(topicMatches('plant/+/alarm', 'plant/a/b/alarm')).toBe(false)
    expect(topicMatches('+/alarm', 'a/b/alarm')).toBe(false)
    expect(topicMatches('plant/#', 'plant')).toBe(true)
    expect(topicMatches('plant/#', 'plant/a/b')).toBe(true)
    expect(topicMatches('plant/#', 'planters/a')).toBe(false)
    expect(topicMatches('#', 'anything/at/all')).toBe(true)
    expect(topicMatches('a/b', 'a/b/c')).toBe(false)
    expect(topicMatches('a/b', 'a/b')).toBe(true)
  })

  test('首层通配符不匹配 $ 保留主题，显式 $ 过滤器仍可匹配', () => {
    expect(topicMatches('#', '$SYS/uptime')).toBe(false)
    expect(topicMatches('+/uptime', '$SYS/uptime')).toBe(false)
    expect(topicMatches('+/bar', '$foo/bar')).toBe(false)
    expect(topicMatches('$SYS/#', '$SYS/uptime')).toBe(true)
    expect(topicMatches('foo/+', 'foo/$bar')).toBe(true)
  })

  test('每消费者只投递匹配主题的帧，不把别的主题当自己的数据', async () => {
    const inbox = new MessageInbox()
    const alarm = inbox.listen(['plant/+/alarm'])
    const telemetry = inbox.listen(['plant/+/telemetry'])
    inbox.accept(frame('plant/a/telemetry', '{"temperature":21}'))
    inbox.accept(frame('plant/a/alarm', '{"code":"E1"}'))
    expect(new TextDecoder().decode((await alarm.next()).payload)).toBe('{"code":"E1"}')
    expect(new TextDecoder().decode((await telemetry.next()).payload)).toBe('{"temperature":21}')
    inbox.remove(alarm)
    inbox.remove(telemetry)
  })
})
