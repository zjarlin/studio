/**
 * 通用视觉定位契约。
 *
 * 该模块只处理坐标、候选和 provider 编排。截图编码、网络请求、UI 自动化
 * 以及动作执行都由宿主通过接口注入，因此可以在浏览器、服务端或测试环境复用。
 */

export type GroundingPoint = readonly [number, number]
export type GroundingBox = readonly [number, number, number, number]

export interface GroundingFrame {
  width: number
  height: number
  image?: unknown
  mimeType?: string
  sequence?: number
  capturedAt?: number
  metadata?: Record<string, unknown>
}

export interface GroundingCandidate {
  id?: string
  label?: string
  name?: string
  text?: string
  x?: number
  y?: number
  bounds?: GroundingBox | { left: number; top: number; right: number; bottom: number }
  rect?: GroundingBox | { left: number; top: number; right: number; bottom: number }
  center?: GroundingPoint
  visible?: boolean
  hidden?: boolean
  offscreen?: boolean
  disabled?: boolean
  enabled?: boolean
  confidence?: number
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface GroundingRequest {
  frame: GroundingFrame
  query?: string
  target?: string
  labels?: readonly string[]
  candidates?: readonly GroundingCandidate[]
  coarsePoint?: GroundingPoint | null
  metadata?: Record<string, unknown>
}

export interface GroundingResult {
  point?: GroundingPoint | null
  candidate?: GroundingCandidate
  confidence?: number
  source?: string
  error?: string
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface GroundingProvider {
  ground(input: GroundingRequest, signal?: AbortSignal): Promise<GroundingResult>
}

export interface GroundingTimeoutOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export interface GroundingServiceOptions {
  provider?: GroundingProvider
  timeoutMs?: number
  allowDisabled?: boolean
}

export interface GroundingResolution extends GroundingResult {
  status: "grounded" | "fallback"
  point: GroundingPoint | null
  source: "local" | "provider" | "coarse" | "none"
}

const POINT_PATTERN = /\[\s*(?:\(\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\)|(\d{1,4})\s*,\s*(\d{1,4}))\s*\]|<\s*point\s*>\s*(\d{1,4})\s*[, ]\s*(\d{1,4})\s*<\s*\/\s*point\s*>|\(\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\)/gi
const GENERIC_LABELS = new Set([
  "",
  "ui element",
  "button",
  "element",
  "target",
  "icon",
  "link",
  "input",
  "field",
  "area",
  "screen",
  "here",
  "there",
  "it",
  "这里",
  "那里",
  "按钮",
  "图标",
  "它",
])

/** 将 UI 标签统一成适合精确比较的形式。 */
export function normalizeTargetName(raw: string): string {
  let text = raw
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/gu, " ")
    .trim()
    .replace(/^(?:the|a|an)\s+/u, "")
    .replace(/\s+(?:button|tab|link|icon|checkbox|field|box|item|menu)$/u, "")
  return text.trim()
}

/** 从模型文本中提取唯一的 0..1000 归一化坐标。 */
export function parseNorm1000Point(content: string): GroundingPoint | null {
  const matches = [...content.trim().matchAll(POINT_PATTERN)]
  if (matches.length !== 1) return null
  const match = matches[0]
  if (!match) return null
  const x = Number(match[1] ?? match[3] ?? match[5] ?? match[7])
  const y = Number(match[2] ?? match[4] ?? match[6] ?? match[8])
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 1000 || y < 0 || y > 1000) {
    return null
  }
  return [x, y]
}

function positiveInteger(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.trunc(value)) : fallback
}

/** 计算围绕粗定位点的、限制在屏幕内的裁剪框。 */
export function computeZoomCrop(
  screenSize: readonly [number, number],
  coarsePoint: GroundingPoint | null,
  options: { cropRatio?: number; minWidth?: number; minHeight?: number } = {},
): GroundingBox {
  const width = positiveInteger(screenSize[0], 1)
  const height = positiveInteger(screenSize[1], 1)
  if (coarsePoint === null) return [0, 0, width, height]

  const ratio = Number.isFinite(options.cropRatio) && (options.cropRatio ?? 0) > 0
    ? options.cropRatio!
    : 0.45
  const cropWidth = Math.min(width, Math.max(positiveInteger(options.minWidth ?? 480, 480), Math.round(width * ratio)))
  const cropHeight = Math.min(height, Math.max(positiveInteger(options.minHeight ?? 360, 360), Math.round(height * ratio)))
  const centerX = Math.max(0, Math.min(width - 1, Math.trunc(coarsePoint[0])))
  const centerY = Math.max(0, Math.min(height - 1, Math.trunc(coarsePoint[1])))
  const left = Math.max(0, Math.min(width - cropWidth, centerX - Math.floor(cropWidth / 2)))
  const top = Math.max(0, Math.min(height - cropHeight, centerY - Math.floor(cropHeight / 2)))
  return [left, top, left + cropWidth, top + cropHeight]
}

/** 将裁剪图内的 0..1000 坐标映射回完整屏幕像素。 */
export function mapCropNorm1000ToScreen(
  normPoint: GroundingPoint,
  cropBox: GroundingBox,
  screenSize: readonly [number, number],
): GroundingPoint {
  const [left, top, right, bottom] = cropBox
  const cropWidth = Math.max(1, right - left)
  const cropHeight = Math.max(1, bottom - top)
  const width = positiveInteger(screenSize[0], 1)
  const height = positiveInteger(screenSize[1], 1)
  const x = left + Math.round(normPoint[0] * Math.max(1, cropWidth - 1) / 1000)
  const y = top + Math.round(normPoint[1] * Math.max(1, cropHeight - 1) / 1000)
  return [Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))]
}

function candidateLabel(candidate: GroundingCandidate): string {
  return String(candidate.label ?? candidate.name ?? candidate.text ?? "")
}

type GroundingRect = { left: number; top: number; right: number; bottom: number }

function isGroundingRect(value: unknown): value is GroundingRect {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const rect = value as Record<string, unknown>
  return [rect.left, rect.top, rect.right, rect.bottom].every((item) => typeof item === "number" && Number.isFinite(item))
}

function candidatePoint(candidate: GroundingCandidate): GroundingPoint | null {
  if (candidate.center && candidate.center.length >= 2) {
    const [x, y] = candidate.center
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y]
  }
  const geometry = candidate.bounds ?? candidate.rect
  if (Array.isArray(geometry) && geometry.length >= 4) {
    const [left, top, right, bottom] = geometry
    if ([left, top, right, bottom].every(Number.isFinite)) {
      return [(left + right) / 2, (top + bottom) / 2]
    }
  }
  if (isGroundingRect(geometry)) {
    const { left, top, right, bottom } = geometry
    return [(left + right) / 2, (top + bottom) / 2]
  }
  if (Number.isFinite(candidate.x) && Number.isFinite(candidate.y)) return [candidate.x!, candidate.y!]
  return null
}

function candidateUsable(candidate: GroundingCandidate, allowDisabled: boolean): boolean {
  if (candidate.hidden === true || candidate.visible === false || candidate.offscreen === true) return false
  if (!allowDisabled && (candidate.disabled === true || candidate.enabled === false)) return false
  return candidatePoint(candidate) !== null
}

/** 只接受唯一的、可见的、可定位的精确标签匹配，避免跳到错误控件。 */
export function findExactGroundingCandidate(
  targetLabel: string,
  candidates: readonly GroundingCandidate[],
  options: { allowDisabled?: boolean } = {},
): GroundingCandidate | null {
  const needle = normalizeTargetName(targetLabel)
  if (GENERIC_LABELS.has(needle)) return null
  const matches = candidates.filter((candidate) =>
    normalizeTargetName(candidateLabel(candidate)) === needle
    && candidateUsable(candidate, options.allowDisabled ?? false),
  )
  return matches.length === 1 ? matches[0] ?? null : null
}

/** 返回唯一精确候选的中心点；多个相同标签会安全失败。 */
export function findExactGroundingPoint(
  targetLabel: string,
  candidates: readonly GroundingCandidate[],
  options: { allowDisabled?: boolean } = {},
): GroundingPoint | null {
  const candidate = findExactGroundingCandidate(targetLabel, candidates, options)
  return candidate ? candidatePoint(candidate) : null
}

/** 与 Python 参考实现同义的别名，便于迁移调用方。 */
export const findExactAnchor = findExactGroundingPoint

export class GroundingTimeoutError extends Error {
  constructor(message = "Grounding operation timed out") {
    super(message)
    this.name = "GroundingTimeoutError"
  }
}

export class GroundingAbortError extends Error {
  constructor(message = "Grounding operation aborted") {
    super(message)
    this.name = "AbortError"
  }
}

function abortError(reason: unknown): GroundingAbortError {
  const error = new GroundingAbortError()
  if (reason instanceof Error && reason.message) error.message = reason.message
  return error
}

/** 将外部取消和超时合并为 provider 可使用的 AbortSignal。 */
export function createGroundingSignal(options: GroundingTimeoutOptions = {}): {
  signal: AbortSignal
  cancel: () => void
  dispose: () => void
} {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const abortFromParent = (): void => controller.abort(options.signal?.reason)
  if (options.signal) {
    if (options.signal.aborted) abortFromParent()
    else options.signal.addEventListener("abort", abortFromParent, { once: true })
  }
  if (options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs >= 0) {
    timer = setTimeout(() => controller.abort(new GroundingTimeoutError()), options.timeoutMs)
  }
  const dispose = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    options.signal?.removeEventListener("abort", abortFromParent)
  }
  return { signal: controller.signal, cancel: () => controller.abort(), dispose }
}

/** 执行一个可取消的异步操作；超时和取消都会被传递给操作。 */
export async function withGroundingTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: GroundingTimeoutOptions = {},
): Promise<T> {
  const combined = createGroundingSignal(options)
  try {
    if (combined.signal.aborted) {
      throw abortError(combined.signal.reason)
    }
    const operationPromise = operation(combined.signal)
    return await new Promise<T>((resolve, reject) => {
      let settled = false
      const finish = (callback: () => void): void => {
        if (settled) return
        settled = true
        combined.signal.removeEventListener("abort", onAbort)
        callback()
      }
      const onAbort = (): void => {
        const reason = combined.signal.reason
        finish(() => reject(reason instanceof GroundingTimeoutError ? reason : abortError(reason)))
      }
      combined.signal.addEventListener("abort", onAbort, { once: true })
      operationPromise.then(
        (value) => finish(() => resolve(value)),
        (error: unknown) => finish(() => reject(error)),
      )
      if (combined.signal.aborted) onAbort()
    })
  } finally {
    combined.dispose()
  }
}

function isValidPoint(value: unknown): value is GroundingPoint {
  return Array.isArray(value)
    && value.length >= 2
    && Number.isFinite(value[0])
    && Number.isFinite(value[1])
}

/**
 * 先查本地候选，再调用可选 provider；provider 失败或超时时返回粗定位点，
 * 这样视觉增强失败不会把动作坐标改成一个未经验证的值。
 */
export class GroundingService {
  readonly provider?: GroundingProvider
  readonly timeoutMs?: number
  readonly allowDisabled: boolean

  constructor(options: GroundingServiceOptions = {}) {
    this.provider = options.provider
    this.timeoutMs = options.timeoutMs
    this.allowDisabled = options.allowDisabled ?? false
  }

  async resolve(
    request: GroundingRequest,
    options: GroundingTimeoutOptions = {},
  ): Promise<GroundingResolution> {
    const target = request.target ?? request.query ?? request.labels?.[0]
    if (target && request.candidates) {
      const candidate = findExactGroundingCandidate(target, request.candidates, {
        allowDisabled: this.allowDisabled,
      })
      if (candidate) {
        const point = candidatePoint(candidate)
        if (point) {
          return { status: "grounded", point, candidate, source: "local", confidence: 1 }
        }
      }
    }

    if (!this.provider) {
      return {
        status: "fallback",
        point: request.coarsePoint ?? null,
        source: request.coarsePoint ? "coarse" : "none",
        error: "No grounding provider is configured",
      }
    }

    try {
      const result = await withGroundingTimeout(
        (signal) => this.provider!.ground(request, signal),
        { signal: options.signal, timeoutMs: options.timeoutMs ?? this.timeoutMs },
      )
      if (isValidPoint(result.point)) {
        return { ...result, status: "grounded", point: [result.point[0], result.point[1]], source: "provider" }
      }
      return {
        ...result,
        status: "fallback",
        point: request.coarsePoint ?? null,
        source: request.coarsePoint ? "coarse" : "none",
        error: result.error ?? "Grounding provider returned no valid point",
      }
    } catch (error: unknown) {
      if (error instanceof GroundingAbortError && options.signal?.aborted) throw error
      return {
        status: "fallback",
        point: request.coarsePoint ?? null,
        source: request.coarsePoint ? "coarse" : "none",
        error: error instanceof Error ? error.message : "Grounding provider failed",
      }
    }
  }
}
