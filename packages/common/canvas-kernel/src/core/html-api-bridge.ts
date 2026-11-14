import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'
import { restoreUploadForm } from './html-upload.mjs'
import { validateExportFile } from './html-export.mjs'

export type HtmlApiInvoker = (code: string, variables: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>
export type HtmlFileSaver = (blob: Blob, fileName: string, mimeType: string | undefined, signal: AbortSignal) => Promise<void>
export type HtmlApiUploader = (code: string, form: FormData, variables: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>
export const HTML_DOWNLOAD_MAX_BYTES = 16 * 1024 * 1024

function fileMetadata(fileName: unknown, mimeType: unknown) {
  if (typeof fileName !== 'string' || fileName.length < 1 || fileName.length > 180 || fileName.trim() !== fileName ||
      ['.', '..'].includes(fileName) || /[\x00-\x1f\x7f/\\<>:"|?*]/.test(fileName)) throw new Error('下载文件名无效，不能包含路径或控制字符')
  if (mimeType !== undefined && (typeof mimeType !== 'string' || mimeType.length > 127 || !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(mimeType))) throw new Error('下载MIME类型无效')
  return { fileName, mimeType: mimeType as string | undefined }
}

/** 显式父页面保存能力；iframe没有download权限，也不能提供URL。 */
export const saveHtmlBlob: HtmlFileSaver = async (blob, name, mime, signal) => {
  const { fileName, mimeType } = fileMetadata(name, mime)
  if (!(blob instanceof Blob) || blob.size > HTML_DOWNLOAD_MAX_BYTES) throw new Error('下载文件超过16 MiB或格式无效')
  signal.throwIfAborted()
  const url = URL.createObjectURL(mimeType ? new Blob([blob], { type: mimeType }) : blob)
  const anchor = document.createElement('a')
  try {
    anchor.href = url
    anchor.download = fileName
    anchor.hidden = true
    document.body.appendChild(anchor)
    signal.throwIfAborted()
    anchor.click()
    // 给浏览器下载任务读取对象URL的机会；无论成功/失败都回收。
    await new Promise<void>((resolve, reject) => {
      const finish = () => { signal.removeEventListener('abort', abort); resolve() }
      const timer = setTimeout(finish, 1000)
      const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason) }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
  } finally { anchor.remove(); URL.revokeObjectURL(url) }
}
interface Pending {
  exportBytes?: number
  node: string
  controller: AbortController
  timer: ReturnType<typeof setTimeout>
  reject: (message: string) => void
}

/** 仅接受本层 iframe 的按标识请求；每次请求都有有界生命周期。 */
export function createHtmlApiBridge(options: {
  frame: (node: string) => HTMLIFrameElement | undefined
  invoke: () => HtmlApiInvoker | undefined
  enabled: () => boolean
  saveFile?: () => HtmlFileSaver | undefined
  upload?: () => HtmlApiUploader | undefined
  timeout?: number
  ticketTimeout?: number
}) {
  const pending = new Map<string, Pending>()
  let exportBytes = 0
  let exportCount = 0
  function release(key: string, entry: Pending) {
    if (pending.get(key) !== entry) return
    pending.delete(key)
    clearTimeout(entry.timer)
    if (entry.exportBytes !== undefined) {
      exportBytes -= entry.exportBytes
      exportCount--
    }
  }
  const downloads = new Map<string, { node: string; source: Window; blob: Blob; timer: ReturnType<typeof setTimeout> }>()
  function deleteDownload(ticket: string) {
    const entry = downloads.get(ticket)
    if (entry) clearTimeout(entry.timer)
    downloads.delete(ticket)
  }
  function cancelNode(node?: string, message = '图元请求已取消') {
    for (const [ticket, entry] of downloads) if (node === undefined || entry.node === node) deleteDownload(ticket)
    for (const [key, item] of pending) {
      if (node !== undefined && item.node !== node) continue
      release(key, item)
      item.controller.abort(new Error(message))
      item.reject(message)
    }
  }
  function handle(node: string, source: MessageEventSource | null, data: Record<string, unknown>): boolean {
    const frame = options.frame(node)
    if (!frame?.contentWindow || source !== frame.contentWindow) return false
    if (!['api-request', 'api-cancel', 'file-save', 'file-export', 'api-upload'].includes(String(data.kind))) return false
    const target = frame.contentWindow
    const requestId = data.requestId
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(requestId)) return true
    const key = node + '\u0000' + requestId
    const reply = (ok: boolean, value: unknown, downloadTicket?: string) => {
      if (target.closed) return
      try {
        target.postMessage({ channel: HTML_LIVE_MESSAGE, kind: 'api-result', requestId, ok,
          ...(ok ? { value, ...(downloadTicket ? { downloadTicket } : {}) } : { error: String(value) }) }, '*')
      } catch (error) {
        console.warn('[canvas] 图元响应无法送达', error)
      }
    }
    if (data.kind === 'api-cancel') {
      const item = pending.get(key)
      if (item) {
        release(key, item)
        item.controller.abort(new Error('图元请求已取消'))
      }
      return true
    }
    if (pending.has(key)) return true
    const invoke = options.invoke()
    const saveFile = options.saveFile?.()
    const upload = options.upload?.()
    const exporting = data.kind === 'file-export'
    const saving = data.kind === 'file-save' || exporting
    const uploading = data.kind === 'api-upload'
    if (!options.enabled() || (saving ? !saveFile : uploading ? !upload : !invoke)) { reply(false, '当前图元不可调用接口、上传或保存文件'); return true }
    if (pending.size >= 64) { reply(false, '图元并发请求过多'); return true }
    if (!saving && (typeof data.code !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(data.code) ||
        !data.variables || typeof data.variables !== 'object' || Array.isArray(data.variables))) {
      reply(false, '图元接口请求格式无效'); return true
    }
    try { if (!saving) {
      if (JSON.stringify(data.variables).length > 65536) throw new Error('图元接口变量过大')
    } } catch { reply(false, '图元接口变量必须是有界 JSON'); return true }
    let exported: ReturnType<typeof validateExportFile> | undefined
    if (exporting) {
      try {
        exported = validateExportFile(data.blob, data.fileName, data.mimeType)
        if (exportCount >= 4 || exportBytes + exported.blob.size > 32 * 1024 * 1024) throw new Error('导出并发超过4份或32 MiB')
      } catch (error) { reply(false, error instanceof Error ? error.message : '导出格式无效'); return true }
    }
    const controller = new AbortController()
    const entry: Pending = {
      node, controller, ...(exported ? { exportBytes: exported.blob.size } : {}),
      timer: setTimeout(() => {
        release(key, entry)
        controller.abort(new Error('图元接口请求超时'))
        reply(false, '图元接口请求超时')
      }, options.timeout ?? 15000),
      reject: (message) => reply(false, message)
    }
    pending.set(key, entry)
    if (exported) { exportBytes += exported.blob.size; exportCount++ }
    Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      if (!options.enabled() || options.frame(node)?.contentWindow !== target) throw new Error('图元运行状态或身份已改变')
      if (exported) return saveFile!(exported.blob, exported.fileName, exported.mimeType, controller.signal)
      if (saving) {
        const ticket = typeof data.downloadTicket === 'string' ? data.downloadTicket : ''
        const download = downloads.get(ticket)
        if (!download || download.node !== node || download.source !== target) throw new Error('下载票据无效、已使用或已过期')
        const metadata = fileMetadata(data.fileName, data.mimeType)
        deleteDownload(ticket)
        return saveFile!(download.blob, metadata.fileName, metadata.mimeType, controller.signal)
      }
      if (uploading) return upload!(data.code as string, restoreUploadForm(data.entries), data.variables as Record<string, unknown>, controller.signal)
      return invoke!(data.code as string, data.variables as Record<string, unknown>, controller.signal)
    })
      .then((value) => {
        if (pending.get(key) !== entry) return
        if (value instanceof Blob) {
          if (value.size > HTML_DOWNLOAD_MAX_BYTES) throw new Error('下载文件超过16 MiB')
          if (downloads.size >= 4 || [...downloads.values()].reduce((total, item) => total + item.blob.size, value.size) > 32 * 1024 * 1024) throw new Error('下载暂存超过4份或32 MiB，请先保存已有文件')
          const ticket = crypto.randomUUID()
          downloads.set(ticket, { node, source: target, blob: value, timer: setTimeout(() => deleteDownload(ticket), options.ticketTimeout ?? 60000) })
          reply(true, value, ticket)
          return
        }
        const json = JSON.stringify(value ?? null)
        if (json.length > 4 * 1024 * 1024) throw new Error('图元接口响应超过 4 MiB')
        reply(true, JSON.parse(json))
      }).catch((cause) => {
        if (pending.get(key) === entry) reply(false, cause instanceof Error ? cause.message : '图元接口调用失败')
      }).finally(() => {
        release(key, entry)
      })
    return true
  }
  return { handle, cancelNode, pendingCount: () => pending.size, downloadCount: () => downloads.size, exportBytes: () => exportBytes, exportCount: () => exportCount }
}
