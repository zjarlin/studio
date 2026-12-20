import { computed, shallowRef } from 'vue'
import { z } from 'zod'
import type { Context } from '@deepseek-ai/cordis'
import Login from './Login.vue'
import { installHostPorts } from './host-ports'

const identity = z.object({
  user: z.string(),
  tenant: z.string(),
  role: z.enum(['admin', 'operator', 'viewer']),
  homeTenant: z.string().optional(),
  anonymous: z.boolean().optional(),
  permissions: z.array(z.string()).optional(),
})

function createSession() {
  const principal = shallowRef<z.infer<typeof identity>>()
  const ready = computed(() => !!principal.value)
  const isAdmin = computed(() => principal.value?.role === 'admin')
  const tabsKey = computed(() => `studio.tabs:${JSON.stringify([principal.value?.tenant, principal.value?.user])}`)
  async function request(path: string, body?: BodyInit, method: 'POST' | 'PATCH' | 'PUT' = 'POST') {
    const headers = ['login','accounts','plugin-roles','department-memberships','agent/pi-config','settings'].includes(path) ? { 'Content-Type': 'application/json' } : undefined
    const response = await fetch(`/api/${path}`, body === undefined ? {} : { method, body, headers })
    if (response.status === 401) {
      if (path === 'session' && (!principal.value || principal.value.anonymous === true)) {
        // 首次读取会话未登录时回退匿名超管：交给 App 的 ready 处理。
        return
      }
      if (path !== 'login' && principal.value && principal.value.anonymous !== true) {
        sessionStorage.removeItem(tabsKey.value)
        principal.value = undefined
        location.reload()
        return
      }
      // 登录失败或匿名态下的其他 401 继续解析响应并抛出服务端错误。
    }
    const data = await response.json()
    if (!response.ok) {
      throw Error(String(data?.msg ?? data).replace(/^Error: /, ''))
    }
    return data
  }
  async function login(user: string, tenant: string, password: string) {
    const result = await request('login', JSON.stringify({ user, tenant, password }))
    principal.value = identity.parse(result)
  }
  async function logout() {
    await request('logout', '')
    sessionStorage.removeItem(tabsKey.value)
    history.replaceState(null, '', location.pathname)
    location.reload()
  }
  async function switchTenant(tenant: string) {
    const result = await request('session/tenant', JSON.stringify({ tenant }))
    principal.value = identity.parse(result)
  }
  return { principal, ready, isAdmin, tabsKey, login, logout, switchTenant, request, component: Login }
}
export type Session = ReturnType<typeof createSession>
export default {
  name: 'auth',
  async apply(ctx: Context) {
    const session = createSession()
    session.principal.value = identity.optional().parse(await session.request('session'))
    ctx.provide('std:auth', session)
    ctx.effect(() => installHostPorts(session))
  },
}
