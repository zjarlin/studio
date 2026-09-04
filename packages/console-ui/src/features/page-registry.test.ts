import { describe, expect, it } from 'vitest'

import type { ConsoleFeatureSpi, ConsolePageProps } from '@/spi'

import { createConsolePageRegistry, resolvePage } from './page-registry'

describe('catalog page registry', () => {
  it('discovers lazy pages from their colocated route catalog', () => {
    expect(resolvePage('studio.library')).toBeDefined()
    expect(resolvePage('studio.frontend-generation')).toBeDefined()
    expect(resolvePage('studio.api-docs')).toBeDefined()
    expect(resolvePage('agent.chat')).toBeDefined()
    expect(resolvePage('studio.pipeline')).toBeUndefined()
    expect(resolvePage('agent.settings')).toBeUndefined()
    expect(resolvePage('not.registered')).toBeUndefined()
  })

  it('assembles externally supplied page contributions through the public SPI', () => {
    const contribution = {
      routeKey: 'external.page',
      loadPage: async () => ({ default: (_props: ConsolePageProps) => null }),
    } satisfies ConsoleFeatureSpi

    const registry = createConsolePageRegistry([contribution])

    expect(registry.contributions).toEqual([contribution])
    expect(registry.resolvePage('external.page')).toBeDefined()
    expect(() => createConsolePageRegistry([contribution, contribution])).toThrow('重复页面 routeKey')
  })
})
