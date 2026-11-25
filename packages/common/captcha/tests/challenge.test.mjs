import assert from 'node:assert/strict'
import test from 'node:test'
import { newChallenge } from '../backend/challenge.ts'

test('本地题可独立换题，每题只能尝试一次，不签发凭证', () => {
  const first = newChallenge()
  const second = newChallenge()
  assert.notEqual(first, second)
  assert.equal(first.check(0), 'missed')
  assert.equal(first.check(first.target), 'expired')
  assert.equal(second.check(second.target), 'matched')
  assert.equal(second.check(second.target), 'expired')
})

test('非数值不能通过，过期后不能验证', (t) => {
  assert.equal(newChallenge().check(NaN), 'missed')
  t.mock.timers.enable({ apis: ['Date'], now: 1 })
  const challenge = newChallenge()
  t.mock.timers.tick(120_000)
  assert.equal(challenge.check(challenge.target), 'expired')
})

test('释放宿主后不再接受原上下文的题目', () => {
  const host = new AbortController()
  const challenge = newChallenge(host.signal)
  host.abort()
  assert.equal(challenge.check(challenge.target), 'expired')
})
