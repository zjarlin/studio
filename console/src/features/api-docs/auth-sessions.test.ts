import { describe, expect, it } from 'vitest'

import { createAuthSession } from './auth-sessions'

describe('API auth sessions', () => {
  it('keeps a named token only in the caller-owned session value', () => {
    const session = createAuthSession(' 管理员 ', ' token ')
    expect(session).toMatchObject({ name: '管理员', token: 'token' })
    expect(session.id).toBeTruthy()
  })

  it('rejects unnamed or empty sessions', () => {
    expect(() => createAuthSession('', 'token')).toThrow('登录态名称不能为空')
    expect(() => createAuthSession('管理员', '')).toThrow('Bearer Token 不能为空')
  })
})
