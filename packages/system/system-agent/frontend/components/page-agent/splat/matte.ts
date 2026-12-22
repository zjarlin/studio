/** 单图前景抠图：U2Netp ONNX 输出显著图，作为 3DGS 的 alpha 掩码。 */
export const MATTE_MODEL_URL = 'models/u2netp.onnx'

export type MatteStatus = (message: string) => void

interface WorkerReply {
  type: 'status' | 'result' | 'error'
  id: string
  message?: string
  alpha?: ArrayBuffer
  dims?: number[]
}

function absolute(url: string): string {
  return new URL(url, document.baseURI).href
}

function resampleAlpha(alpha: Float32Array, dims: number[], width: number, height: number): Float32Array {
  const sourceHeight = dims[dims.length - 2]
  const sourceWidth = dims[dims.length - 1]
  if (sourceWidth === width && sourceHeight === height) return alpha
  const result = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(sourceHeight - 1, Math.floor(((y + 0.5) * sourceHeight) / height))
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(sourceWidth - 1, Math.floor(((x + 0.5) * sourceWidth) / width))
      result[y * width + x] = alpha[sy * sourceWidth + sx]
    }
  }
  return result
}

let worker: Worker | undefined
let sequence = 0
const pending = new Map<string, {
  resolve: (value: { alpha: Float32Array; dims: number[] }) => void
  reject: (error: Error) => void
  status?: MatteStatus
}>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./matte-worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const message = event.data
    if (!message?.id) return
    const entry = pending.get(message.id)
    if (!entry) return
    if (message.type === 'status') {
      entry.status?.(message.message ?? '')
      return
    }
    pending.delete(message.id)
    if (message.type === 'error') {
      entry.reject(new Error(message.message || '抠图失败'))
      return
    }
    entry.resolve({
      alpha: new Float32Array(message.alpha ?? new ArrayBuffer(0)),
      dims: message.dims ?? [],
    })
  }
  worker.onerror = (event) => {
    const error = new Error(event.message || '抠图工作线程异常')
    for (const entry of pending.values()) entry.reject(error)
    pending.clear()
  }
  return worker
}

/** 输入与深度模型相同的 518×518 RGBA，返回同尺寸的 0–1 alpha 掩码。 */
export async function estimateMatte(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  status?: MatteStatus,
): Promise<Float32Array> {
  const id = `matte-${Date.now()}-${sequence++}`
  const active = getWorker()
  const copy = rgba.slice()
  const result = await new Promise<{ alpha: Float32Array; dims: number[] }>((resolve, reject) => {
    pending.set(id, { resolve, reject, status })
    active.postMessage({
      type: 'matte',
      id,
      rgba: copy.buffer,
      width,
      height,
      modelUrl: absolute(MATTE_MODEL_URL),
      wasmBase: new URL('ort/', document.baseURI).href,
    }, [copy.buffer])
  })
  return resampleAlpha(result.alpha, result.dims, width, height)
}
