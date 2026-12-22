
export const DEPTH_MODEL_SIZE = 518
export const DEPTH_MODEL_URL = 'models/depth-anything-v2-small-q4f16.onnx'

export type DepthStatus = (message: string) => void

export interface DepthEstimate {
  rgba: Uint8ClampedArray
  width: number
  height: number
  depth: Float32Array
  sourceName: string
}

interface WorkerReply {
  type: 'status' | 'result' | 'error'
  id: string
  message?: string
  depth?: ArrayBuffer
  dims?: number[]
  stage?: string
}

function absolute(url: string): string {
  return new URL(url, document.baseURI).href
}

async function loadBitmap(source: File | string): Promise<ImageBitmap> {
  if (typeof source !== 'string') return createImageBitmap(source)
  const url = new URL(source, document.baseURI)
  if (!['http:', 'https:', 'data:', 'blob:'].includes(url.protocol)) {
    throw new Error('图片地址必须是 http(s)、data 或 blob URL')
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`图片下载失败：HTTP ${response.status}`)
  return createImageBitmap(await response.blob())
}

function drawLetterbox(bitmap: ImageBitmap): { imageData: ImageData; sourceName: string } {
  const canvas = document.createElement('canvas')
  canvas.width = DEPTH_MODEL_SIZE
  canvas.height = DEPTH_MODEL_SIZE
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('浏览器不支持 2D 画布')
  context.clearRect(0, 0, DEPTH_MODEL_SIZE, DEPTH_MODEL_SIZE)
  const scale = Math.min(DEPTH_MODEL_SIZE / bitmap.width, DEPTH_MODEL_SIZE / bitmap.height)
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const x = Math.floor((DEPTH_MODEL_SIZE - width) / 2)
  const y = Math.floor((DEPTH_MODEL_SIZE - height) / 2)
  context.drawImage(bitmap, x, y, width, height)
  return {
    imageData: context.getImageData(0, 0, DEPTH_MODEL_SIZE, DEPTH_MODEL_SIZE),
    sourceName: '',
  }
}

function resampleDepth(depth: Float32Array, dims: number[]): Float32Array {
  const sourceHeight = dims[dims.length - 2]
  const sourceWidth = dims[dims.length - 1]
  if (sourceWidth === DEPTH_MODEL_SIZE && sourceHeight === DEPTH_MODEL_SIZE) return depth
  const result = new Float32Array(DEPTH_MODEL_SIZE * DEPTH_MODEL_SIZE)
  for (let y = 0; y < DEPTH_MODEL_SIZE; y += 1) {
    const sy = Math.min(sourceHeight - 1, Math.floor((y / DEPTH_MODEL_SIZE) * sourceHeight))
    for (let x = 0; x < DEPTH_MODEL_SIZE; x += 1) {
      const sx = Math.min(sourceWidth - 1, Math.floor((x / DEPTH_MODEL_SIZE) * sourceWidth))
      result[y * DEPTH_MODEL_SIZE + x] = depth[sy * sourceWidth + sx]
    }
  }
  return result
}

let worker: Worker | undefined
let sequence = 0
const pending = new Map<string, { resolve: (value: { depth: Float32Array; dims: number[] }) => void; reject: (error: Error) => void; status?: DepthStatus }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./depth-worker.ts', import.meta.url), { type: 'module' })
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
      entry.reject(new Error(message.message || '深度估计失败'))
      return
    }
    entry.resolve({
      depth: new Float32Array(message.depth ?? new ArrayBuffer(0)),
      dims: message.dims ?? [],
    })
  }
  worker.onerror = (event) => {
    const error = new Error(event.message || '深度工作线程异常')
    for (const entry of pending.values()) entry.reject(error)
    pending.clear()
  }
  return worker
}

async function runWorker(imageData: ImageData, status?: DepthStatus): Promise<{ depth: Float32Array; dims: number[] }> {
  const id = `depth-${Date.now()}-${sequence++}`
  const active = getWorker()
  const rgba = imageData.data.slice()
  return await new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, status })
    active.postMessage({
      type: 'estimate',
      id,
      rgba: rgba.buffer,
      width: imageData.width,
      height: imageData.height,
      modelUrl: absolute(DEPTH_MODEL_URL),
      wasmBase: new URL('ort/', document.baseURI).href,
    }, [rgba.buffer])
  })
}

/** 单图 → 深度图。模型随前端静态资源提供，不走第三方推理服务。 */
export async function estimateDepth(source: File | string, status?: DepthStatus): Promise<DepthEstimate> {
  status?.('读取图片…')
  const bitmap = await loadBitmap(source)
  try {
    const { imageData } = drawLetterbox(bitmap)
    const result = await runWorker(imageData, status)
    const depth = resampleDepth(result.depth, result.dims)
    return {
      rgba: imageData.data,
      width: DEPTH_MODEL_SIZE,
      height: DEPTH_MODEL_SIZE,
      depth,
      sourceName: typeof source === 'string' ? source.split('/').pop() ?? 'image' : source.name,
    }
  } finally {
    bitmap.close()
  }
}

/** 供查看器/测试复用：重置工作线程（例如模型文件被替换后）。 */
export function disposeDepthWorker(): void {
  worker?.terminate()
  worker = undefined
  for (const entry of pending.values()) entry.reject(new Error('深度工作线程已重置'))
  pending.clear()
}
