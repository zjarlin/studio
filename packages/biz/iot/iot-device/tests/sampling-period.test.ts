import { expect, test } from 'bun:test'
import { nextSamplingTime } from '../backend/runtime/sampling-period.ts'

test('采集耗时不叠加到周期，慢采集跳过错过的时隙', () => {
  expect(nextSamplingTime(1000, 2000, 3000)).toBe(4000)
  expect(nextSamplingTime(1000, 4000, 3000)).toBe(4000)
  expect(nextSamplingTime(1000, 7500, 3000)).toBe(10000)
})
