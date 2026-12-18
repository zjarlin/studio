/**
 * Page Agent 语音输入控制器（浏览器 Web Speech API 薄封装）。
 *
 * 仅作为 PageAgent.vue 的内部模块使用，不从 index.ts 公共门面导出。
 * 不持久化任何语音内容，也不负责把文本发送给模型。
 */

export type VoiceState = 'idle' | 'listening' | 'stopping' | 'error' | 'unsupported'

export type VoiceErrorCode =
  | 'unsupported'
  | 'not-allowed'
  | 'insecure-context'
  | 'no-speech'
  | 'audio-capture'
  | 'network'
  | 'aborted'
  | 'unknown'

export interface VoiceSnapshot {
  state: VoiceState
  finalText: string
  interimText: string
  error?: VoiceErrorCode
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

export interface SpeechRecognitionEventLike {
  resultIndex?: number
  results: ArrayLike<SpeechRecognitionResultLike>
}

export interface SpeechRecognitionErrorEventLike {
  error?: string
}

export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike

export interface MediaStreamTrackLike {
  stop(): void
}

export interface MediaStreamLike {
  getTracks(): MediaStreamTrackLike[]
}

export interface MediaDevicesLike {
  getUserMedia(constraints: { audio: boolean }): Promise<MediaStreamLike>
}

export interface SpeechScope {
  SpeechRecognition?: SpeechRecognitionConstructorLike | null
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike | null
  isSecureContext?: boolean
  navigator?: {
    mediaDevices?: MediaDevicesLike
  }
}

export type VoiceInputAvailability = 'ready' | 'unsupported' | 'insecure-context' | 'media-unavailable'

/** 麦克风申请失败携带稳定错误码，界面无需解析浏览器错误文案。 */
export class MicrophoneAccessError extends Error {
  readonly code: VoiceErrorCode

  constructor(code: VoiceErrorCode, options?: ErrorOptions) {
    super('麦克风权限申请失败', options)
    this.name = 'MicrophoneAccessError'
    this.code = code
  }
}

export interface VoiceControllerOptions {
  createRecognition?: () => SpeechRecognitionLike | null
  onChange?: (snapshot: VoiceSnapshot) => void
  onError?: (code: VoiceErrorCode) => void
  onFinish?: (text: string) => void
}

export interface VoiceController {
  start(locale?: string): boolean
  stop(): void
  abort(): void
  reset(): void
  getSnapshot(): VoiceSnapshot
}

function defaultScope(): SpeechScope | undefined {
  if (typeof window !== 'undefined') return window as unknown as SpeechScope
  if (typeof globalThis !== 'undefined') return globalThis as unknown as SpeechScope
  return undefined
}

export function speechRecognitionConstructor(
  scope?: SpeechScope | null
): SpeechRecognitionConstructorLike | null {
  const target = scope === undefined ? defaultScope() : scope ?? undefined
  if (!target) return null
  const ctor = target.SpeechRecognition ?? target.webkitSpeechRecognition
  return typeof ctor === 'function' ? ctor : null
}

/** 同时检查识别 API、安全上下文与媒体设备能力，避免把仅暴露构造器的明文页面判为可用。 */
export function voiceInputAvailability(scope?: SpeechScope | null): VoiceInputAvailability {
  const target = scope === undefined ? defaultScope() : scope ?? undefined
  if (!speechRecognitionConstructor(target)) return 'unsupported'
  if (target?.isSecureContext !== true) return 'insecure-context'
  const getUserMedia = target.navigator?.mediaDevices?.getUserMedia
  return typeof getUserMedia === 'function' ? 'ready' : 'media-unavailable'
}

export function isSpeechInputSupported(scope?: SpeechScope | null): boolean {
  return voiceInputAvailability(scope) === 'ready'
}

function microphoneError(error: unknown): VoiceErrorCode {
  const name = error && typeof error === 'object' && 'name' in error
    ? String((error as { name?: unknown }).name ?? '')
    : ''
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'not-allowed'
    case 'AbortError':
      return 'aborted'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'NotReadableError':
    case 'TrackStartError':
    case 'OverconstrainedError':
      return 'audio-capture'
    default:
      return 'audio-capture'
  }
}

/** 先由 getUserMedia 触发浏览器权限申请并立即释放音轨，再交给语音识别器。 */
export async function requestMicrophonePermission(scope?: SpeechScope | null): Promise<void> {
  const target = scope === undefined ? defaultScope() : scope ?? undefined
  const availability = voiceInputAvailability(target)
  if (availability === 'unsupported') throw new MicrophoneAccessError('unsupported')
  if (availability === 'insecure-context') throw new MicrophoneAccessError('insecure-context')
  if (availability !== 'ready' || !target?.navigator?.mediaDevices) {
    throw new MicrophoneAccessError('audio-capture')
  }
  let stream: MediaStreamLike
  try {
    stream = await target.navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    throw new MicrophoneAccessError(microphoneError(error), { cause: error })
  }
  for (const track of stream.getTracks()) {
    track.stop()
  }
}

export function speechLang(locale = 'zh'): string {
  const value = String(locale || 'zh').trim().toLowerCase()
  return value.startsWith('en') ? 'en-US' : 'zh-CN'
}

export function mapSpeechError(error?: string): VoiceErrorCode {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'not-allowed'
    case 'no-speech':
      return 'no-speech'
    case 'audio-capture':
      return 'audio-capture'
    case 'network':
      return 'network'
    case 'aborted':
      return 'aborted'
    default:
      return 'unknown'
  }
}

function joinSegments(segments: Map<number, string>, separator: string): string {
  return [...segments.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, text]) => text.trim())
    .filter(Boolean)
    .join(separator)
}

function normalizeTranscript(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function createVoiceController(options: VoiceControllerOptions = {}): VoiceController {
  let state: VoiceState = 'idle'
  let finalText = ''
  let interimText = ''
  let error: VoiceErrorCode | undefined
  let recognition: SpeechRecognitionLike | null = null
  let active = false
  let session = 0
  let separator = ''
  const finalSegments = new Map<number, string>()
  const interimSegments = new Map<number, string>()

  function snapshot(): VoiceSnapshot {
    return error ? { state, finalText, interimText, error } : { state, finalText, interimText }
  }

  function emit(): void {
    options.onChange?.(snapshot())
  }

  function detach(target: SpeechRecognitionLike | null): void {
    if (!target) return
    target.onstart = null
    target.onresult = null
    target.onerror = null
    target.onend = null
  }

  function clearText(): void {
    finalSegments.clear()
    interimSegments.clear()
    finalText = ''
    interimText = ''
  }

  function applyResult(event: SpeechRecognitionEventLike): void {
    const results = event.results
    const start = Math.max(0, event.resultIndex ?? 0)
    for (let index = start; index < results.length; index++) {
      const entry = results[index]
      if (!entry) continue
      const text = normalizeTranscript(entry[0]?.transcript)
      if (!text) {
        if (entry.isFinal) {
          finalSegments.set(index, '')
          interimSegments.delete(index)
        }
        continue
      }
      if (entry.isFinal) {
        finalSegments.set(index, text)
        interimSegments.delete(index)
      } else {
        interimSegments.set(index, text)
      }
    }
    finalText = joinSegments(finalSegments, separator)
    interimText = joinSegments(interimSegments, separator)
    emit()
  }

  function fail(code: VoiceErrorCode): void {
    detach(recognition)
    recognition = null
    active = false
    session++
    state = 'error'
    error = code
    emit()
    options.onError?.(code)
  }

  function handleResult(current: number, event: SpeechRecognitionEventLike): void {
    if (current !== session || !active) return
    applyResult(event)
  }

  function handleError(current: number, event: SpeechRecognitionErrorEventLike): void {
    if (current !== session || !active) return
    const code = mapSpeechError(event?.error)
    if (code === 'aborted') {
      detach(recognition)
      recognition = null
      active = false
      session++
      state = 'idle'
      error = undefined
      clearText()
      emit()
      return
    }
    fail(code)
  }

  function handleEnd(current: number): void {
    if (current !== session || !active) return
    detach(recognition)
    recognition = null
    active = false
    session++
    state = 'idle'
    error = undefined
    finalText = finalText.trim()
    interimText = ''
    const completed = finalText
    emit()
    if (completed) options.onFinish?.(completed)
  }

  function start(locale = 'zh'): boolean {
    if (active || state === 'listening' || state === 'stopping') return false
    const recognitionLang = speechLang(locale)
    let next: SpeechRecognitionLike | null = null
    try {
      next = options.createRecognition
        ? options.createRecognition()
        : (() => {
            const ctor = speechRecognitionConstructor()
            return ctor ? new ctor() : null
          })()
    } catch {
      next = null
    }
    if (!next) {
      state = 'unsupported'
      error = 'unsupported'
      emit()
      options.onError?.('unsupported')
      return false
    }
    session++
    const current = session
    clearText()
    error = undefined
    separator = recognitionLang.startsWith('en') ? ' ' : ''
    next.lang = recognitionLang
    next.continuous = true
    next.interimResults = true
    recognition = next
    active = true
    next.onstart = null
    next.onresult = (event) => handleResult(current, event)
    next.onerror = (event) => handleError(current, event)
    next.onend = () => handleEnd(current)
    state = 'listening'
    emit()
    try {
      next.start()
    } catch {
      if (current === session && active) fail('unknown')
      return false
    }
    return state === 'listening'
  }

  function stop(): void {
    if (state !== 'listening' || !recognition) return
    state = 'stopping'
    emit()
    try {
      recognition.stop()
    } catch {
      if (active) fail('unknown')
    }
  }

  function abort(): void {
    const current = recognition
    detach(current)
    recognition = null
    active = false
    session++
    if (current) {
      try {
        current.abort()
      } catch {
        // 浏览器在识别未开始时 abort 会抛错，忽略即可。
      }
    }
    state = 'idle'
    error = undefined
    clearText()
    emit()
  }

  return {
    start,
    stop,
    abort,
    reset: abort,
    getSnapshot: snapshot
  }
}
