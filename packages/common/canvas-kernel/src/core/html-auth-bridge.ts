import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'

/** 画布可安全交给 HTML 沙箱的宿主鉴权元数据；令牌与存储永远不在此端口上。 */
export interface HtmlHostAuthPort {
  getTenantId: () => string | number | undefined
  getVisitTenantId?: () => string | number | undefined
  setVisitTenantId?: (id: string | number) => void
  hasSession: () => boolean
  /** 当前会话修订号；登录、退出和切租户时必须递增。 */
  revision: () => number
  /** 由宿主做最终角色判定，缺失时一律禁止写操作。 */
  canSetVisitTenant?: () => boolean
}

interface Pending {
  node: string
  source: Window
  timer: ReturnType<typeof setTimeout>
  reply: (ok: boolean, value: unknown) => void
}

function tenantId(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('宿主租户标识无效')
    return String(value)
  }
  if (typeof value !== 'string' || value.length > 128 || value.trim() !== value || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) {
    throw new Error('宿主租户标识无效')
  }
  return value
}

function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error('宿主会话修订号无效')
  return Number(value)
}

/** 生成只读快照；即使宿主端口误带私密字段，也不会被结构化克隆到 iframe。 */
function authSnapshot(auth: HtmlHostAuthPort) {
  return {
    tenantId: tenantId(auth.getTenantId()),
    visitTenantId: tenantId(auth.getVisitTenantId?.()),
    hasSession: auth.hasSession() === true,
    sessionRevision: revision(auth.revision()),
    canSetVisitTenant: Boolean(auth.setVisitTenantId && auth.canSetVisitTenant?.() === true)
  }
}

/**
 * HTML 图元的受限鉴权桥。
 *
 * 每次请求都绑定到本层 iframe，只开放快照与切租户两个方法；切租户还会在父窗口
 * 重新检查角色与可写端口。身份变化由 LiveLayer 销毁整个浏览上下文，避免旧租户的
 * Vue 状态、HTTP 缓存和脚本状态继续存活。
 */
export function createHtmlAuthBridge(options: {
  frame: (node: string) => HTMLIFrameElement | undefined
  auth: () => HtmlHostAuthPort | undefined
  enabled: () => boolean
  timeout?: number
}) {
  const pending = new Map<string, Pending>()
  const maxPending = 8

  function release(key: string, entry: Pending) {
    if (pending.get(key) !== entry) return false
    pending.delete(key)
    clearTimeout(entry.timer)
    return true
  }

  function cancelNode(node?: string, message = '图元鉴权请求已取消') {
    for (const [key, entry] of pending) {
      if (node !== undefined && entry.node !== node) continue
      if (!release(key, entry)) continue
      entry.reply(false, message)
    }
  }

  function handle(node: string, source: MessageEventSource | null, data: Record<string, unknown>): boolean {
    const frame = options.frame(node)
    const target = frame?.contentWindow
    if (!target || source !== target) return false
    if (!['host-auth-request', 'host-auth-cancel'].includes(String(data.kind))) return false
    const requestId = data.requestId
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(requestId)) return true
    const key = node + '\u0000' + requestId
    const reply = (ok: boolean, value: unknown) => {
      if (options.frame(node)?.contentWindow !== target || target.closed) return
      try {
        target.postMessage({
          channel: HTML_LIVE_MESSAGE,
          kind: 'host-auth-result',
          requestId,
          ok,
          ...(ok ? { value } : { error: String(value).slice(0, 4096) })
        }, '*')
      } catch (cause) {
        console.warn('[canvas] 图元鉴权响应无法送达', cause)
      }
    }
    if (data.kind === 'host-auth-cancel') {
      const entry = pending.get(key)
      if (entry) {
        release(key, entry)
        reply(false, '图元鉴权请求已取消')
      }
      return true
    }
    if (pending.has(key)) {
      reply(false, '重复的图元鉴权请求')
      return true
    }
    if (pending.size >= maxPending) {
      reply(false, '图元鉴权请求过多')
      return true
    }
    const auth = options.auth()
    if (!options.enabled() || !auth) {
      reply(false, '当前图元不可读取宿主鉴权上下文')
      return true
    }
    if (!['snapshot', 'setVisitTenantId'].includes(String(data.method))) {
      reply(false, '不支持的宿主鉴权方法')
      return true
    }
    const entry: Pending = {
      node,
      source: target,
      timer: setTimeout(() => {
        if (!release(key, entry)) return
        reply(false, '图元鉴权请求超时')
      }, options.timeout ?? 5000),
      reply
    }
    pending.set(key, entry)
    Promise.resolve().then(() => {
      // 超时或取消可能已先结束请求，迟到任务不得再执行宿主操作。
      if (pending.get(key) !== entry) throw new Error('图元鉴权请求已结束')
      if (!options.enabled() || options.frame(node)?.contentWindow !== target || target.closed) {
        throw new Error('图元运行状态或身份已改变')
      }
      const current = options.auth()
      if (!current) throw new Error('当前图元不可读取宿主鉴权上下文')
      if (data.method === 'snapshot') return authSnapshot(current)
      if (current.canSetVisitTenant?.() !== true || !current.setVisitTenantId) {
        throw new Error('当前角色无权切换访问租户')
      }
      const next = tenantId(data.tenantId)
      if (!next) throw new Error('目标租户标识不能为空')
      current.setVisitTenantId(next)
      return authSnapshot(current)
    }).then((value) => {
      if (!release(key, entry)) return
      reply(true, value)
    }).catch((cause) => {
      if (!release(key, entry)) return
      reply(false, cause instanceof Error ? cause.message : '图元鉴权请求失败')
    })
    return true
  }

  return {
    handle,
    cancelNode,
    pendingCount: () => pending.size
  }
}
