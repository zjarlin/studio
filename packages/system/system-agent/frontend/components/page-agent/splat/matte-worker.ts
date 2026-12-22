/// <reference lib="WebWorker" />
import * as ort from 'onnxruntime-web'

const worker = self as unknown as DedicatedWorkerGlobalScope
const MODEL_SIZE = 320
let sessionPromise: Promise<ort.InferenceSession> | undefined
let sessionModel = ''

function post(type: string, payload: Record<string, unknown>, transfer: Transferable[] = []) {
  worker.postMessage({ type, ...payload }, transfer)
}

async function createSession(modelUrl: string, wasmBase: string) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.simd = true
  ort.env.wasm.wasmPaths = {
    mjs: new URL('ort-wasm-simd-threaded.mjs', wasmBase).href,
    wasm: new URL('ort-wasm-simd-threaded.wasm', wasmBase).href,
  }
  return ort.InferenceSession.create(modelUrl, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
}

function getSession(modelUrl: string, wasmBase: string) {
  if (sessionPromise && sessionModel === modelUrl) return sessionPromise
  sessionModel = modelUrl
  sessionPromise = createSession(modelUrl, wasmBase).catch((error) => {
    sessionPromise = undefined
    throw error
  })
  return sessionPromise
}

/** 把 518×518 的 RGBA 最近邻缩到 U2Net 输入的 320×320，并按 ImageNet 均值/方差归一化。 */
function preprocess(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const input = new Float32Array(MODEL_SIZE * MODEL_SIZE * 3)
  const plane = MODEL_SIZE * MODEL_SIZE
  for (let y = 0; y < MODEL_SIZE; y += 1) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / MODEL_SIZE))
    for (let x = 0; x < MODEL_SIZE; x += 1) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / MODEL_SIZE))
      const offset = (sy * width + sx) * 4
      const index = y * MODEL_SIZE + x
      input[index] = (rgba[offset] / 255 - 0.485) / 0.229
      input[plane + index] = (rgba[offset + 1] / 255 - 0.456) / 0.224
      input[plane * 2 + index] = (rgba[offset + 2] / 255 - 0.406) / 0.225
    }
  }
  return input
}

worker.onmessage = async (event: MessageEvent) => {
  const message = event.data as {
    type: 'matte'
    id: string
    rgba: ArrayBuffer
    width: number
    height: number
    modelUrl: string
    wasmBase: string
  }
  if (message?.type !== 'matte') return
  const { id } = message
  try {
    post('status', { id, stage: 'loading-model', message: '加载抠图模型…' })
    const session = await getSession(message.modelUrl, message.wasmBase)
    post('status', { id, stage: 'preprocess', message: '整理主体张量…' })
    const input = preprocess(new Uint8ClampedArray(message.rgba), message.width, message.height)
    const tensor = new ort.Tensor('float32', input, [1, 3, MODEL_SIZE, MODEL_SIZE])
    post('status', { id, stage: 'inference', message: '提取主体轮廓…' })
    const result = await session.run({ [session.inputNames[0]]: tensor })
    const output = result[session.outputNames[0]]
    const raw = output.data instanceof Float32Array ? output.data : Float32Array.from(output.data as ArrayLike<number>)
    let min = Infinity
    let max = -Infinity
    for (const value of raw) {
      if (value < min) min = value
      if (value > max) max = value
    }
    const span = Math.max(1e-6, max - min)
    const alpha = new Float32Array(raw.length)
    for (let index = 0; index < raw.length; index += 1) {
      alpha[index] = Math.min(1, Math.max(0, (raw[index] - min) / span))
    }
    const buffer = alpha.buffer.slice(0) as ArrayBuffer
    post('result', { id, alpha: buffer, dims: [...output.dims] }, [buffer])
  } catch (error) {
    post('error', { id, message: error instanceof Error ? error.message : String(error) })
  }
}

export {}
