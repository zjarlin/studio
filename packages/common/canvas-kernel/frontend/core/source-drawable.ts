import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'

/** 位图只活到本次合成结束；不缓存跨文档或跨节点的像素。 */
export function createSourceDrawable(options: {
  frame: (id: string) => HTMLIFrameElement | undefined
  canvas: (id: string) => HTMLCanvasElement | undefined
  changed: (id: string, reason: string) => void
}) {
  let sequence = 0
  const sessions = new Map<string, { generation: number; enabled: boolean; pixels: number }>()
  function configure(id: string, enabled: boolean, continuous = false) {
    let session = sessions.get(id)
    if (!session) { session = { generation: ++sequence, enabled, pixels: 0 }; sessions.set(id, session) }
    session.enabled = enabled
    options.frame(id)?.contentWindow?.postMessage({ channel: HTML_LIVE_MESSAGE, kind: 'source-config', ...session, continuous }, '*')
    if (!enabled) {
      session.pixels = 0
      const canvas = options.canvas(id)
      if (canvas) { canvas.width = 0; canvas.height = 0 }
      options.changed(id, 'requested-dom')
    }
  }
  function remove(id: string) {
    sessions.delete(id)
    const canvas = options.canvas(id)
    if (canvas) { canvas.width = 0; canvas.height = 0 }
    options.changed(id, 'pending')
  }
  function handle(id: string | undefined, event: MessageEvent) {
    const data = event.data
    if (data?.kind !== 'source-bitmap' && data?.kind !== 'source-dom') return false
    const bitmap = data.bitmap
    const isBitmap = typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap
    const session = id ? sessions.get(id) : undefined
    const valid = id && session?.enabled && options.frame(id)?.contentWindow === event.source && session.generation === data.generation
    if (data.kind === 'source-dom') {
      if (valid) {
        session.enabled = false
        session.pixels = 0
        const canvas = options.canvas(id)
        if (canvas) { canvas.width = 0; canvas.height = 0 }
        options.changed(id, String(data.reason || 'dom'))
      }
      return true
    }
    try {
      if (!isBitmap || !valid) return true
      const canvas = options.canvas(id)
      const source = options.frame(id)
      const pixels = bitmap.width * bitmap.height
      const allocated = [...sessions.values()].reduce((total, value) => total + value.pixels, 0) - session.pixels
      if (!canvas || !source || sessions.size > 64 || bitmap.width < 1 || bitmap.height < 1 ||
          bitmap.width > Math.ceil(source.clientWidth * 2) || bitmap.height > Math.ceil(source.clientHeight * 2) ||
          bitmap.width > 4096 || bitmap.height > 4096 || pixels > 8388608 || allocated + pixels > 33554432) {
        configure(id, false)
        options.changed(id, 'size-budget')
        return true
      }
      const context = canvas.getContext('2d')
      if (!context) throw new Error('canvas-context-unavailable')
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0)
      session.pixels = pixels
      canvas.dataset.sourceFrames = String(Number(canvas.dataset.sourceFrames || 0) + 1)
      options.changed(id, 'native')
      options.frame(id)?.contentWindow?.postMessage({ channel: HTML_LIVE_MESSAGE, kind: 'source-ack', generation: session.generation }, '*')
    } catch (error) {
      if (id) { configure(id, false); options.changed(id, String(error)) }
    } finally {
      if (isBitmap) bitmap.close()
    }
    return true
  }
  return { configure, remove, handle, clear: () => sessions.clear() }
}
