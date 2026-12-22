/// <reference lib="WebWorker" />
import * as ort from 'onnxruntime-web'

const worker = self as unknown as DedicatedWorkerGlobalScope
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

function depthToFloat(data: ort.Tensor['data']): Float32Array {
  return data instanceof Float32Array ? data : Float32Array.from(data as ArrayLike<number>)
}

worker.onmessage = async (event: MessageEvent) => {
  const message = event.data as {
    type: 'estimate'
    id: string
    rgba: ArrayBuffer
    width: number
    height: number
    modelUrl: string
    wasmBase: string
  }
  if (message?.type !== 'estimate') return
  const { id } = message
  try {
    post('status', { id, stage: 'loading-model', message: '加载深度模型…' })
    const session = await getSession(message.modelUrl, message.wasmBase)
    post('status', { id, stage: 'preprocess', message: '整理图片张量…' })
    const pixels = new Uint8ClampedArray(message.rgba)
    const size = message.width * message.height
    const input = new Float32Array(size * 3)
    for (let index = 0; index < size; index += 1) {
      input[index] = pixels[index * 4] / 255
      input[size + index] = pixels[index * 4 + 1] / 255
      input[size * 2 + index] = pixels[index * 4 + 2] / 255
    }
    const tensor = new ort.Tensor('float32', input, [1, 3, message.height, message.width])
    post('status', { id, stage: 'inference', message: '估计单图深度…' })
    const result = await session.run({ [session.inputNames[0]]: tensor })
    const output = result[session.outputNames[0]]
    const depth = depthToFloat(output.data)
    const buffer = depth.buffer.slice(0) as ArrayBuffer
    post('result', {
      id,
      depth: buffer,
      dims: [...output.dims],
    }, [buffer])
  } catch (error) {
    post('error', {
      id,
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

export {}
