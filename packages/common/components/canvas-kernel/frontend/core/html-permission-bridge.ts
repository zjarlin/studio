import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'

/** 宿主权限判定的只读入口；语义与 `@zjarlin/ui-ports/host` 的 `checkPermi` 一致：任一命中即放行。 */
export type HtmlPermissionCheck = (codes: string[]) => boolean

const MAX_CODES = 32
const CODE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

function requestId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null
}

/** 沙箱只能给权限码，不能给「结论」：判定永远由宿主现算。 */
function codesOf(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_CODES) {
    throw new Error(`权限码必须是 1 至 ${MAX_CODES} 项的字符串数组`)
  }
  const codes = value.map((item) => {
    if (typeof item !== 'string' || !CODE.test(item)) {
      throw new Error('权限码必须由字母、数字与 ._:- 组成，长度 1 至 128')
    }
    return item
  })
  return [...new Set(codes)]
}

/**
 * HTML 图元的权限桥。
 *
 * 页面控件（动作按钮、表格行内动作）在组件形态里用宿主的 `checkPermi` 判权限，
 * 放进 iframe 之后就再也拿不到那个端口了 —— 少这一条，没权限的按钮会照样画在画布上，
 * 点了才被后端拒绝。这里只回答一个问题：「这些权限码，当前会话有没有命中」，
 * 请求绑定到具体 iframe，判定函数每次现取，换角色、登出立刻生效。
 */
export function createHtmlPermissionBridge(options: {
  frame: (node: string) => HTMLIFrameElement | undefined
  permission: () => HtmlPermissionCheck | undefined
  enabled: () => boolean
}) {
  function handle(node: string, source: MessageEventSource | null, data: Record<string, unknown>): boolean {
    if (String(data.kind) !== 'permission-request') return false
    const target = options.frame(node)?.contentWindow
    if (!target || source !== target) return false
    const id = requestId(data.requestId)
    if (!id) return true
    const reply = (allowed: boolean, error?: string) => {
      if (options.frame(node)?.contentWindow !== target || target.closed) return
      try {
        target.postMessage({
          channel: HTML_LIVE_MESSAGE,
          kind: 'permission-result',
          requestId: id,
          allowed,
          ...(error ? { error } : {})
        }, '*')
      } catch (cause) {
        console.warn('[canvas] 图元权限响应无法送达', cause)
      }
    }
    // 设计态 / 未就绪一律回答「没有权限」：作者侧只会看到 false，不会把一次编辑态点击
    // 误当成「宿主权限服务挂了」。
    if (!options.enabled()) {
      reply(false)
      return true
    }
    let codes: string[]
    try {
      codes = codesOf(data.codes)
    } catch (cause) {
      reply(false, cause instanceof Error ? cause.message : '图元权限请求格式无效')
      return true
    }
    const check = options.permission()
    if (!check) {
      // 宿主没接权限端口（只读大屏、桌面壳）时按 `checkPermi` 的缺省约定：一律拒绝。
      reply(false)
      return true
    }
    let allowed = false
    try {
      allowed = check(codes) === true
    } catch (cause) {
      reply(false, cause instanceof Error ? cause.message : '宿主权限判定失败')
      return true
    }
    reply(allowed)
    return true
  }

  return { handle }
}