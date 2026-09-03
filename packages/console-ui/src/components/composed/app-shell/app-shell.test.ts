import { describe, expect, it } from 'vitest'

import { toSplat } from './app-shell'

describe('app shell path', () => {
  it('removes only the current application base path', () => {
    expect(toSplat('/console/agent/chat')).toBe('agent/chat')
    expect(toSplat('/report/designer', '/report/')).toBe('designer')
    expect(toSplat('/console/agent/chat', '/report')).toBe('console/agent/chat')
  })
})
