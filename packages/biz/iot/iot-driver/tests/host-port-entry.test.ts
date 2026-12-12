import { describe, expect, test } from 'bun:test'
import { decoratedProviders } from '@zjarlin/cordis-ext/backend'
import '../backend/controllers.ts'
import { DriverHostPort } from '../shared/index.ts'

describe('驱动包的 controllers 入口自足', () => {
  test('单独装载 controllers 也登记 DriverHostPort provider', () => {
    const providers = decoratedProviders().filter((entry) => entry.contract === DriverHostPort)
    expect(providers).toHaveLength(1)
  })
})
