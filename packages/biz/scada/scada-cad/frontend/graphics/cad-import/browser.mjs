import { CadImportError, validateCadFile } from './index.mjs'

function task(message, signal, transfer = []) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cad.worker.mjs', import.meta.url), { type: 'module' })
    const finish = (error, result) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error) { reject(error) } else { resolve(result) }
    }
    const abort = () => finish(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => finish(new CadImportError('timeout', 'CAD 解析超时，请拆分图纸或减少图层。')), 90000)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => finish(data.error ? new CadImportError(data.error.code, data.error.message) : null, data.result)
    worker.onerror = (event) => finish(new CadImportError('worker', event.message || 'CAD 解析器加载失败，请刷新后重试。'))
    worker.onmessageerror = () => finish(new CadImportError('worker', 'CAD 解析结果传输失败。'))
    try { worker.postMessage(message, transfer) } catch (error) { finish(error) }
  })
}

export async function readCadFile(file, signal) {
  validateCadFile(file)
  signal?.throwIfAborted()
  const buffer = await file.arrayBuffer()
  return task({ kind: 'read', name: file.name, buffer }, signal, [buffer])
}

export function previewCadFile(source, layers, signal, viewport) {
  return task({ kind: 'preview', source, layers, viewport }, signal)
}

/**
 * P&ID 图纸 → 图元组态场景。与 `previewCadFile` 的逐条几何导入是两条路径：
 * 这里按块/位号/名称重建节点与连线，适合「把 CAD 画成组态」；输入同样走 Worker，
 * 解析 12 MiB 的 DWG 转 DXF 时不会卡住编辑主线程。
 */
export function cadGraphicsOf(source, options, signal) {
  return task({ kind: 'graphics', source, options }, signal)
}
