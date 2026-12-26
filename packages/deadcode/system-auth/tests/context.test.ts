import { describe, expect, test } from 'bun:test'
import {
  TENANT_HEADER,
  VISIT_TENANT_HEADER,
  isPlatformError,
  type LoginPrincipal,
} from '@zjarlin/platform-http-contract/shared'
import * as contextApi from '../backend/context.ts'

const principal: LoginPrincipal = {
  userId: 1,
  userType: 1,
  tenantId: '02002',
  permissions: ['GET:/system/tenant/**'],
  roles: [],
}

describe('HTTP 上下文的租户规范化', () => {
  test('请求头、JWT 与代访问租户都归一成 bigint 文本', () => {
    const headers = new Headers({
      [TENANT_HEADER]: '02002',
      [VISIT_TENANT_HEADER]: '0002002',
    })
    const parsed = contextApi.parseTenantHeaders(headers)
    expect(parsed).toEqual({ tenantId: '2002', visitTenantId: '2002' })

    const context = contextApi.buildHttpContext(headers, principal, 'token')
    expect(context.principal?.tenantId).toBe('2002')
    expect(context.visitTenantId).toBe('2002')
  })

  test('前导零不再制造“跨租户无权限”，真正不同租户仍拒绝', () => {
    const same = contextApi.buildHttpContext(
      new Headers({ [TENANT_HEADER]: '2002' }),
      principal,
      null,
    )
    expect(same.visitTenantId).toBe('2002')

    try {
      contextApi.buildHttpContext(
        new Headers({ [TENANT_HEADER]: '02003' }),
        principal,
        null,
      )
      throw new Error('应当抛错')
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      expect((error as { readonly kind?: string }).kind).toBe('authorization')
    }
  })

  test('没有请求头时，主体上的前导零也被归一', () => {
    const context = contextApi.buildHttpContext(new Headers(), principal, null)
    expect(context.principal?.tenantId).toBe('2002')
    expect(context.visitTenantId).toBe('2002')
  })

  test('非法与越界租户号在进入业务前拒绝', () => {
    for (const value of ['2x', '9223372036854775808']) {
      const headers = new Headers({ [TENANT_HEADER]: value })
      expect(() => contextApi.parseTenantHeaders(headers)).toThrow()
    }
  })
})
