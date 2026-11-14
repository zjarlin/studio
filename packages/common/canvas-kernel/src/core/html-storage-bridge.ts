import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'
import {
  htmlStorageNamespace,
  type HtmlHostStoragePort,
  type HtmlStorageArea,
  type HtmlStorageScope
} from './html-storage.ts'

interface Pending {
  node: string
  source: Window
  scope: string
  timer: ReturnType<typeof setTimeout>
  reply: (ok: boolean, value?: unknown) => void
}

function requestId(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null
}

function area(value: unknown): HtmlStorageArea {
  if (value !== 'local' && value !== 'session') { throw new Error('HTML 图元存储区域无效') }
  return value
}

function storageKey(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 512 || value.includes('\u0000')) {
    throw new Error('HTML 图元存储键必须为 1 至 512 字符且不能包含 NUL')
  }
  return value
}

function storageValue(value: unknown): string {
  if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > 1024 * 1024) {
    throw new Error('HTML 图元存储值必须是字符串且不得超过 1 MiB')
  }
  return value
}

/**
 * HTML 图元 Storage 的父窗口桥。
 *
 * 请求只包含区域、方法和数据；租户、文档与图元命名空间全部由宿主重新计算。
 * 请求绑定到具体 iframe，并在执行前后比较命名空间，切租户或换文档时取消的迟到写入
 * 不会污染新上下文。错误信息保留浏览器 quota 报错的文本，供 `scada.storage.onError` 观察。
 */
export function createHtmlStorageBridge(options: {
  frame: (node: string) => HTMLIFrameElement | undefined
  storage: () => HtmlHostStoragePort | undefined
  scope: (node: string) => HtmlStorageScope | undefined
  enabled: () => boolean
  timeout?: number
}) {
  const pending = new Map<string, Pending>()
  const maxPending = 8

  function release(key: string, entry: Pending): boolean {
    if (pending.get(key) !== entry) return false
    pending.delete(key)
    clearTimeout(entry.timer)
    return true
  }

  function cancelNode(node?: string, message = '图元存储请求已取消') {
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
    if (!['storage-request', 'storage-cancel'].includes(String(data.kind))) return false
    const id = requestId(data.requestId)
    if (!id) return true
    const key = node + '\u0000' + id
    const reply = (ok: boolean, value?: unknown) => {
      if (options.frame(node)?.contentWindow !== target || target.closed) return
      try {
        target.postMessage({
          channel: HTML_LIVE_MESSAGE,
          kind: 'storage-result',
          requestId: id,
          ok,
          ...(ok ? { value } : { error: String(value).slice(0, 4096) })
        }, '*')
      } catch (cause) {
        console.warn('[canvas] 图元存储响应无法送达', cause)
      }
    }
    if (data.kind === 'storage-cancel') {
      const entry = pending.get(key)
      if (entry) {
        release(key, entry)
        reply(false, '图元存储请求已取消')
      }
      return true
    }
    if (pending.has(key)) {
      reply(false, '重复的图元存储请求')
      return true
    }
    if (pending.size >= maxPending) {
      reply(false, '图元存储请求过多')
      return true
    }
    const storage = options.storage()
    const scope = options.scope(node)
    if (!options.enabled() || !storage || !scope) {
      reply(false, '当前图元不可读写隔离存储')
      return true
    }
    let namespace: string
    let storageArea: HtmlStorageArea
    let operation: 'set' | 'remove' | 'clear'
    let itemKey: string | undefined
    let itemValue: string | undefined
    try {
      namespace = htmlStorageNamespace(scope)
      storageArea = area(data.area)
      operation = String(data.method) as 'set' | 'remove' | 'clear'
      if (!['set', 'remove', 'clear'].includes(operation)) { throw new Error('HTML 图元存储方法无效') }
      if (operation !== 'clear') { itemKey = storageKey(data.key) }
      if (operation === 'set') { itemValue = storageValue(data.value) }
    } catch (cause) {
      reply(false, cause instanceof Error ? cause.message : 'HTML 图元存储请求格式无效')
      return true
    }
    const entry: Pending = {
      node,
      source: target,
      scope: namespace,
      timer: setTimeout(() => {
        if (!release(key, entry)) return
        reply(false, '图元存储请求超时')
      }, options.timeout ?? 5000),
      reply
    }
    pending.set(key, entry)
    Promise.resolve().then(async () => {
      if (pending.get(key) !== entry) throw new Error('图元存储请求已结束')
      const currentStorage = options.storage()
      const currentScope = options.scope(node)
      if (!options.enabled() || options.frame(node)?.contentWindow !== target || target.closed || !currentStorage || !currentScope) {
        throw new Error('图元运行状态或隔离范围已改变')
      }
      if (htmlStorageNamespace(currentScope) !== namespace) {
        throw new Error('图元租户、文档或节点身份已改变')
      }
      if (operation === 'set') return currentStorage.set(storageArea, currentScope, itemKey!, itemValue!)
      if (operation === 'remove') return currentStorage.remove(storageArea, currentScope, itemKey!)
      return currentStorage.clear(storageArea, currentScope)
    }).then(() => {
      if (!release(key, entry)) return
      reply(true)
    }).catch((cause) => {
      if (!release(key, entry)) return
      reply(false, cause instanceof Error ? cause.message : '图元存储请求失败')
    })
    return true
  }

  return { handle, cancelNode, pendingCount: () => pending.size }
}
