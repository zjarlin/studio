import { describe, expect, test } from 'bun:test'
import { BunPasswordHasher, BunPasswordVerifier } from '../backend/bun-password.ts'

/**
 * `./bun-password` 子路径导出的两条约束。
 *
 * 这条用例守的不是 BCrypt 本身（那是 Bun 的事），而是**装配契约**：
 *
 * 1. 摘要前缀必须是 `$2b$12$` —— cost 12 与 Kotlin `BCryptPasswordHasher` 对齐。
 *    改成 10 不会让任何登录用例转红，只会让「同一份口令在 JVM / Bun 两侧代价不同」，
 *    而这个差异要等生产上被撞库才看得见。
 * 2. 本文件必须**能从子路径单独加载**，且加载它不要求 `./backend` barrel 里出现
 *    任何运行时全局。所以这里刻意只 import `../backend/bun-password.ts`：
 *    一旦有人把 Bun 实现搬回 barrel，这条用例仍会绿（它没测 barrel），
 *    但 `backend/index.ts` 的浏览器打包会先红 —— 两条互补，别只留一条。
 */
describe('Bun 口令实现（./bun-password 子路径）', () => {
  test('摘要 cost 12，且能校验通过 / 拒绝错误口令', async () => {
    const hasher = new BunPasswordHasher()
    const verifier = new BunPasswordVerifier()
    const encoded = await hasher.hash('Passw0rd!')

    expect(encoded.startsWith('$2b$12$')).toBe(true)
    expect(encoded).toHaveLength(60)
    expect(await verifier.verify('Passw0rd!', encoded)).toBe(true)
    expect(await verifier.verify('Passw0rd?', encoded)).toBe(false)
  })

  test('同一口令两次摘要不同（含随机盐），但都能校验通过', async () => {
    const hasher = new BunPasswordHasher()
    const verifier = new BunPasswordVerifier()
    const first = await hasher.hash('same-secret')
    const second = await hasher.hash('same-secret')

    expect(first).not.toBe(second)
    expect(await verifier.verify('same-secret', first)).toBe(true)
    expect(await verifier.verify('same-secret', second)).toBe(true)
  })
})
