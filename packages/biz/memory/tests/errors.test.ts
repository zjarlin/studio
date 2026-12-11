/**
 * `inStore` 的失败分档：**只有真数据库故障**才回「存储暂不可用」。
 *
 * 这条用例锁的是本轮修掉的缺陷：早先任何非 `MemoryFailure` 的异常都被归成
 * `storage`，于是请求体缺字段导致的 `TypeError: undefined.trim` 对外表现成
 * 503「存储暂不可用」——客户端会把参数错误当成服务故障去重试。
 */
import { describe, expect, test } from 'bun:test'
import { MemoryFailure, inStore, inputError, storageError } from '../backend/service/errors.ts'

function named(name: string, extra: Record<string, unknown> = {}): Error {
  const error = new Error(name)
  error.name = name
  return Object.assign(error, extra)
}

describe('inStore', () => {
  test('业务错误原样透出', async () => {
    const failure = inputError('空间名称须为 1 至 80 个字符')
    const thrown = await inStore(async () => { throw failure }).catch((error) => error)
    expect(thrown).toBe(failure)
  })

  test('tgm-ext 翻译过的连接故障 → storage', async () => {
    for (const name of ['DatabaseUnavailableError', 'DatabaseAuthError']) {
      const thrown = await inStore(async () => { throw named(name) }).catch((error) => error)
      expect(thrown).toBeInstanceOf(MemoryFailure)
      expect(thrown.kind).toBe('storage')
      expect(thrown.message).toContain('存储暂不可用')
    }
  })

  test('驱动码（ECONNRESET / 57P03 / 08xxx）→ storage', async () => {
    for (const code of ['ECONNRESET', 'ETIMEDOUT', '57P03', '08006', 'SQLITE_BUSY']) {
      const thrown = await inStore(async () => {
        throw Object.assign(new Error('driver failure'), { code })
      }).catch((error) => error)
      expect(thrown.kind).toBe('storage')
    }
  })

  test('程序缺陷不再伪装成存储故障', async () => {
    // 就是修前那条真实路径：请求体缺字段 → undefined.trim()。
    const typeError = new TypeError("undefined is not an object (evaluating 'title.trim')")
    const thrown = await inStore(async () => { throw typeError }).catch((error) => error)
    expect(thrown).toBe(typeError)
    expect(thrown).not.toBeInstanceOf(MemoryFailure)
    const rangeError = new RangeError('boom')
    expect(await inStore(async () => { throw rangeError }).catch((error) => error)).toBe(rangeError)
  })

  test('storageError 文案逐字保留旧插件', () => {
    const failure = storageError(new Error('boom'))
    expect(failure.kind).toBe('storage')
    // 对外只这一句（具体原因进日志）：CONTROLLER 的 STORAGE_UNAVAILABLE。
    expect(failure.message.startsWith('存储暂不可用，请稍后重试')).toBe(true)
  })
})
