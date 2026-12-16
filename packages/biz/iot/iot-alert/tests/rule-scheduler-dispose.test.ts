import { describe, expect, test } from 'bun:test'
import { RuleScheduler } from '../backend/service/rule-scheduler.ts'

describe('周期复判调度器关闭等待在途轮次', () => {
  test('在途轮次失败时，并发 dispose 均正常完成，直接 tick 仍保留错误', async () => {
    let rejectLock: ((error: Error) => void) | undefined
    const scheduler = new RuleScheduler(
      {
        tryLock: async () => await new Promise<never>((_resolve, reject) => {
          rejectLock = reject
        }),
      } as never,
      {} as never,
      {} as never,
    )

    const tick = scheduler.tick()
    const firstDispose = scheduler.dispose()
    const secondDispose = scheduler.dispose()
    rejectLock?.(new Error('在途锁失败'))

    await expect(tick).rejects.toThrow('在途锁失败')
    await expect(firstDispose).resolves.toBeUndefined()
    await expect(secondDispose).resolves.toBeUndefined()
  })

  test('后台轮次在 dispose 后失败仍交给启动时注册的错误回调', async () => {
    let lockStarted: (() => void) | undefined
    let rejectLock: ((error: Error) => void) | undefined
    const started = new Promise<void>((resolve) => {
      lockStarted = resolve
    })
    const errors: unknown[] = []
    const scheduler = new RuleScheduler(
      {
        tryLock: async () => await new Promise<never>((_resolve, reject) => {
          rejectLock = reject
          lockStarted?.()
        }),
      } as never,
      {} as never,
      {} as never,
    )

    scheduler.start(1, (error) => errors.push(error))
    await started
    const disposal = scheduler.dispose()
    rejectLock?.(new Error('后台在途锁失败'))

    await expect(disposal).resolves.toBeUndefined()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('后台在途锁失败')
  })
})
