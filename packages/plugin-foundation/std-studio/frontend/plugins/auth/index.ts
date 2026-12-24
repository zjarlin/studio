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
  /**
   * 接口调用。每个端点的响应形状各不相同，形状校验交给各自的解析方
   * （如 `identity.parse`），这里只保证「空正文 / 非 JSON」不会变成 JS 原文报错。
   */
  async function request<T = unknown>(path: string, body?: BodyInit, method: 'POST' | 'PATCH' | 'PUT' = 'POST'): Promise<T> {
    const headers = ['login','accounts','plugin-roles','department-memberships','agent/pi-config','settings','market/settings'].includes(path) ? { 'Content-Type': 'application/json' } : undefined
    const response = await fetch(`/api/${path}`, body === undefined ? {} : { method, body, headers })
    if (response.status === 401) {
      if (path === 'session' && (!principal.value || principal.value.anonymous === true)) {
        // 首次读取会话未登录时回退匿名超管：交给 App 的 ready 处理。
        return undefined as T
      }
      if (path !== 'login' && principal.value && principal.value.anonymous !== true) {
        sessionStorage.removeItem(tabsKey.value)
        principal.value = undefined
        location.reload()
        return undefined as T
      }
      // 登录失败或匿名态下的其他 401 继续解析响应并抛出服务端错误。
    }
    /**
     * 先读正文再解析：网关 502/504 与被断开的连接会回空正文，直接
     * `response.json()` 只会抛 `SyntaxError: Unexpected end of JSON input`，
     * 壳的错误横幅就只能显示这条 JS 原文，看不出是哪个接口、什么状态。
     */
    const text = await response.text()
    let data: unknown
    if (text) {
      try {
        data = JSON.parse(text)
      } catch (cause) {
        throw Object.assign(Error(`服务返回的不是 JSON（HTTP ${response.status}，${path}）`), { cause })
      }
    }
    if (!response.ok) {
      let detail = data === undefined ? '' : String(data)
      if (data && typeof data === 'object' && 'msg' in data) detail = String(data.msg)
      throw Error(detail.replace(/^Error: /, '') || `请求失败（HTTP ${response.status}，${path}）`)
    }
    if (data === undefined) {
      throw Error(`服务返回空响应（HTTP ${response.status}，${path}）`)
    }
    return data as T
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
  async function refreshSession() {
    try {
      principal.value = identity.optional().parse(await request('session'))
    } catch {
      principal.value = undefined
    }
  }
  return { principal, ready, isAdmin, tabsKey, login, logout, switchTenant, refreshSession, request, component: Login }
}
export type Session = ReturnType<typeof createSession>
export default {
  name: 'auth',
  async apply(ctx: Context) {
    const session = createSession()
    try {
      session.principal.value = identity.optional().parse(await session.request('session'))
    } catch (error) {
      // runtime 包会关闭匿名回退：未登录时让登录页承担 401，而不是把登录页整棵打崩。
      session.principal.value = undefined
    }
    ctx.provide('std:auth', session)
    ctx.effect(() => installHostPorts(session))
  },
}
