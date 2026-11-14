/**
 * HTML 图元的宿主存储边界。
 *
 * 浏览器原生 Storage 是 origin 级共享的：如果直接暴露给 iframe，任何页面图元都能
 * 读到同源下别的应用、别的画面甚至认证流程留下的键。这里把“命名空间计算”留在
 * 宿主，沙箱只看到一张按命名空间裁剪过的内存快照，并通过受限消息提交变更。
 */
export type HtmlStorageArea = 'local' | 'session'

export interface HtmlStorageScope {
  /** 访客正在查看的租户；切租户后必须得到新的隔离空间。 */
  tenantId: string | number
  /** 项目画面的稳定标识，不能使用会随每次编辑变化的场景 hash。 */
  documentKey: string | number
  /** 画布节点标识；同名图元的两个实例也不共享私有状态。 */
  symbolId: string
}

export interface HtmlStorageSnapshot {
  local: Record<string, string>
  session: Record<string, string>
}

export interface HtmlHostStoragePort {
  snapshot: (scope: HtmlStorageScope) => HtmlStorageSnapshot
  set: (area: HtmlStorageArea, scope: HtmlStorageScope, key: string, value: string) => void | Promise<void>
  remove: (area: HtmlStorageArea, scope: HtmlStorageScope, key: string) => void | Promise<void>
  clear: (area: HtmlStorageArea, scope: HtmlStorageScope) => void | Promise<void>
}

interface StorageLike {
  readonly length: number
  key: (index: number) => string | null
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  clear: () => void
}

const MAX_PART_LENGTH = 256
const STORAGE_PREFIX = 'zjarlin:html-symbol-storage:v1'

function storagePart(name: string, value: string | number): string {
  const text = String(value)
  if (!text || text.length > MAX_PART_LENGTH) { throw new Error(`HTML 图元存储 ${name} 不能为空且不得超过 ${MAX_PART_LENGTH} 字符`) }
  return encodeURIComponent(text)
}

/** 按固定顺序生成本地存储命名空间；调用方不能传完整命名空间。 */
export function htmlStorageNamespace(scope: HtmlStorageScope): string {
  if (!scope || typeof scope !== 'object') { throw new Error('HTML 图元存储范围无效') }
  return [
    STORAGE_PREFIX,
    storagePart('租户', scope.tenantId),
    storagePart('文档', scope.documentKey),
    storagePart('图元', scope.symbolId)
  ].join(':')
}

/** 校验存储键；空键与 NUL 会让不同浏览器出现不一致行为，因此统一拒绝。 */
export function validateHtmlStorageKey(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 512 || value.includes('\u0000')) {
    throw new Error('HTML 图元存储键必须为 1 至 512 字符且不能包含 NUL')
  }
  return value
}

/** 单次写入上限 1 MiB；宿主仍由浏览器配额兜底，quota 错误会原样经桥返回。 */
export function validateHtmlStorageValue(value: unknown): string {
  if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > 1024 * 1024) {
    throw new Error('HTML 图元存储值必须是字符串且不得超过 1 MiB')
  }
  return value
}

class MemoryStorage implements StorageLike {
  readonly #values = new Map<string, string>()

  get length() { return this.#values.size }
  key(index: number) { return [...this.#values.keys()][index] ?? null }
  getItem(key: string) { return this.#values.get(key) ?? null }
  setItem(key: string, value: string) { this.#values.set(key, value) }
  removeItem(key: string) { this.#values.delete(key) }
  clear() { this.#values.clear() }
}

function nativeStorage(area: HtmlStorageArea, supplied?: StorageLike): StorageLike {
  if (supplied) { return supplied }
  try {
    const storage = area === 'local'
      ? (globalThis as { localStorage?: StorageLike }).localStorage
      : (globalThis as { sessionStorage?: StorageLike }).sessionStorage
    return storage ?? fallback[area]
  } catch (cause) {
    // 访问属性本身就可能抛 SecurityError；不要吞掉，写入时必须让图元看到真实原因。
    throw cause
  }
}

const fallback: Record<HtmlStorageArea, StorageLike> = {
  local: new MemoryStorage(),
  session: new MemoryStorage()
}

function scopedKey(scope: HtmlStorageScope, key: string): string {
  return `${htmlStorageNamespace(scope)}:${encodeURIComponent(validateHtmlStorageKey(key))}`
}

function snapshotArea(storage: StorageLike, namespace: string): Record<string, string> {
  const prefix = `${namespace}:`
  const entries: Array<[string, string]> = []
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const storedKey = storage.key(index)
      if (!storedKey?.startsWith(prefix)) { continue }
      const encoded = storedKey.slice(prefix.length)
      let key: string
      try { key = decodeURIComponent(encoded) } catch { continue }
      const value = storage.getItem(storedKey)
      if (value !== null) { entries.push([key, value]) }
    }
  } catch {
    // 读取快照失败时让图元从空状态启动；后续写入仍会把安全/配额错误显式返回。
    return {}
  }
  entries.sort(([left], [right]) => left.localeCompare(right))
  return Object.fromEntries(entries)
}

/** 浏览器 Storage 的受限适配器；也可注入 fake 供测试或桌面壳使用。 */
export function createBrowserHtmlStorageHost(options: {
  localStorage?: StorageLike
  sessionStorage?: StorageLike
} = {}): HtmlHostStoragePort {
  const resolve = (area: HtmlStorageArea) => nativeStorage(area, area === 'local' ? options.localStorage : options.sessionStorage)
  return {
    snapshot(scope) {
      const namespace = htmlStorageNamespace(scope)
      return {
        local: snapshotArea(resolve('local'), namespace),
        session: snapshotArea(resolve('session'), namespace)
      }
    },
    set(area, scope, key, value) {
      resolve(area).setItem(scopedKey(scope, key), validateHtmlStorageValue(value))
    },
    remove(area, scope, key) {
      resolve(area).removeItem(scopedKey(scope, key))
    },
    clear(area, scope) {
      const storage = resolve(area)
      const prefix = `${htmlStorageNamespace(scope)}:`
      const remove: string[] = []
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index)
        if (key?.startsWith(prefix)) { remove.push(key) }
      }
      for (const key of remove) { storage.removeItem(key) }
    }
  }
}
