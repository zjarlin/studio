/** 视觉代理动作的类型定义、校验和规范化。 */

import type { ScreenSize, ScreenSizeLike } from "./coordinates"

export const ACTION_TYPES = [
  "open_app",
  "click",
  "double_click",
  "right_click",
  "move",
  "drag",
  "type",
  "key",
  "scroll",
  "wait",
  "annotate",
  "done",
  "ask",
  "noop",
] as const

export type ActionType = typeof ACTION_TYPES[number]

export const POINTER_ACTIONS = ["click", "double_click", "right_click", "move", "drag"] as const
export const ANNOTATION_SHAPES = ["circle", "arrow", "rect", "highlight", "text"] as const

export const TYPE_ALIASES: Readonly<Record<string, ActionType>> = {
  open: "open_app",
  launch: "open_app",
  launch_app: "open_app",
  open_url: "open_app",
  left_click: "click",
  single_click: "click",
  doubleclick: "double_click",
  "double-click": "double_click",
  rightclick: "right_click",
  "right-click": "right_click",
  mouse_move: "move",
  moveto: "move",
  move_to: "move",
  keypress: "key",
  press: "key",
  hotkey: "key",
  input: "type",
  text: "type",
  write: "type",
  sleep: "wait",
  finish: "done",
  complete: "done",
  completed: "done",
  annotate_screen: "annotate",
  draw: "annotate",
  clarify: "ask",
  none: "noop",
  idle: "noop",
}

export class ActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ActionError"
  }
}

export interface Action {
  type: ActionType
  x?: number
  y?: number
  to_x?: number
  to_y?: number
  text?: string
  keys?: string
  amount?: number
  duration_ms?: number
  shape?: AnnotationShape
  label?: string
  ttl_ms?: number
  path?: number[][]
}

export type AnnotationShape = typeof ANNOTATION_SHAPES[number]

export interface ParsedPlan {
  action: Action
  thought: string
  message: string
}

export const MODEL_SCREEN_MAX_WIDTH = 1280

const ACTION_TYPE_SET = new Set<string>(ACTION_TYPES)
const POINTER_ACTION_SET = new Set<string>(POINTER_ACTIONS)
const ANNOTATION_SHAPE_SET = new Set<string>(ANNOTATION_SHAPES)

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ActionError(message)
  return value as Record<string, unknown>
}

function finiteNumber(value: unknown, name: string): number {
  if (typeof value === "boolean" || value === null || value === "") {
    throw new ActionError(`field '${name}' must be a number`)
  }
  const result = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(result)) {
    throw new ActionError(`field '${name}' must be a finite number`)
  }
  return result
}

function roundNumber(value: number): number {
  // Python 的 round 在 .5 时取偶数，这里保持参考实现的整数化行为。
  const lower = Math.floor(value)
  const fraction = value - lower
  if (fraction < 0.5) return lower
  if (fraction > 0.5) return lower + 1
  return lower % 2 === 0 ? lower : lower + 1
}

function coerceInt(value: unknown, name: string): number {
  return roundNumber(finiteNumber(value, name))
}

function dimension(value: unknown, name: string): number {
  const result = coerceInt(value, name)
  if (result <= 0) throw new RangeError(`${name} must be positive`)
  return result
}

function isScreenSizeObject(value: ScreenSizeLike): value is ScreenSize {
  return !Array.isArray(value)
}

function screenDimensions(width?: number | ScreenSizeLike, height?: number): [number, number] | undefined {
  if (width === undefined && height === undefined) return undefined
  if (typeof width === "object") {
    if (height !== undefined) throw new TypeError("height must be omitted when width is a screen size")
    if (!isScreenSizeObject(width)) {
      if (width.length !== 2) throw new TypeError("screen size tuple must contain width and height")
      return [dimension(width[0], "screen width"), dimension(width[1], "screen height")]
    }
    const size = width as ScreenSize
    return [dimension(size.width, "screen width"), dimension(size.height, "screen height")]
  }
  if (height === undefined) throw new TypeError("screen height is required")
  return [dimension(width, "screen width"), dimension(height, "screen height")]
}

/** 返回截图缩放到模型最大宽度后的尺寸，保持宽高比。 */
export function modelScreenSize(
  imageSize: readonly [number, number] | ScreenSizeLike,
  maxWidth = MODEL_SCREEN_MAX_WIDTH,
): [number, number] {
  const source = !isScreenSizeObject(imageSize)
    ? [dimension(imageSize[0], "image width"), dimension(imageSize[1], "image height")] as const
    : [dimension((imageSize as ScreenSize).width, "image width"), dimension((imageSize as ScreenSize).height, "image height")] as const
  const limit = coerceInt(maxWidth, "max width")
  if (limit > 0 && source[0] > limit) {
    const ratio = limit / source[0]
    return [limit, Math.max(1, Math.trunc(source[1] * ratio))]
  }
  return [source[0], source[1]]
}

/** 将模型画面中的像素动作按轴缩放回原始屏幕。 */
export function rescaleActionToScreen(
  action: Action,
  fromSize: readonly [number, number] | ScreenSizeLike,
  toSize: readonly [number, number] | ScreenSizeLike,
): Action {
  const from = modelScreenSize(fromSize, 0)
  const to = modelScreenSize(toSize, 0)
  if (from[0] <= 0 || from[1] <= 0 || to[0] <= 0 || to[1] <= 0) {
    throw new RangeError("screen sizes must be positive")
  }
  if (from[0] === to[0] && from[1] === to[1]) return action
  const sx = to[0] / from[0]
  const sy = to[1] / from[1]
  const scaleX = (value: number | undefined): number | undefined =>
    value === undefined ? undefined : Math.max(0, Math.min(to[0] - 1, roundNumber(value * sx)))
  const scaleY = (value: number | undefined): number | undefined =>
    value === undefined ? undefined : Math.max(0, Math.min(to[1] - 1, roundNumber(value * sy)))
  const scaled: Action = {
    ...action,
    x: scaleX(action.x),
    y: scaleY(action.y),
    to_x: scaleX(action.to_x),
    to_y: scaleY(action.to_y),
  }
  if (action.path) {
    scaled.path = action.path
      .filter((point) => Array.isArray(point) && point.length >= 2)
      .map((point) => [
        Math.max(0, Math.min(to[0] - 1, roundNumber(Number(point[0]) * sx))),
        Math.max(0, Math.min(to[1] - 1, roundNumber(Number(point[1]) * sy))),
      ])
  }
  return scaled
}

function optionalString(data: Record<string, unknown>, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = data[name]
    if (value !== undefined && value !== null && String(value) !== "") return String(value)
  }
  return undefined
}

function optionalInt(data: Record<string, unknown>, ...names: string[]): number | undefined {
  for (const name of names) {
    const value = data[name]
    if (value !== undefined && value !== null && value !== "") return coerceInt(value, name)
  }
  return undefined
}

function clampX(value: number | undefined, width: number): number | undefined {
  return value === undefined ? undefined : Math.max(0, Math.min(width - 1, value))
}

function clampY(value: number | undefined, height: number): number | undefined {
  return value === undefined ? undefined : Math.max(0, Math.min(height - 1, value))
}

/** 校验并将模型输出规范化为可执行动作。坐标单位是传入屏幕的像素。 */
export function normalizeAction(raw: unknown, width?: number | ScreenSizeLike, height?: number): Action {
  const data = asRecord(raw, "action must be a JSON object")
  const lowered: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) lowered[key.trim().toLowerCase()] = value
  let rawType = String(lowered.type || lowered.action_type || "").trim().toLowerCase().replaceAll(" ", "_")
  rawType = TYPE_ALIASES[rawType] ?? rawType
  if (!ACTION_TYPE_SET.has(rawType)) {
    throw new ActionError(`unknown action type '${rawType || "?"}' (expected one of ${[...ACTION_TYPES].sort().join(", ")})`)
  }
  const type = rawType as ActionType
  const dims = screenDimensions(width, height)
  const action: Action = { type }
  action.label = optionalString(lowered, "label", "target", "element", "description")

  if (POINTER_ACTION_SET.has(type) || type === "scroll" || type === "annotate") {
    if (type !== "scroll" || ("x" in lowered && "y" in lowered)) {
      const x = optionalInt(lowered, "x")
      const y = optionalInt(lowered, "y")
      if (x !== undefined) action.x = x
      if (y !== undefined) action.y = y
    }
  }

  if (type === "drag") {
    action.to_x = optionalInt(lowered, "to_x", "end_x", "x2", "target_x")
    action.to_y = optionalInt(lowered, "to_y", "end_y", "y2", "target_y")
    if (action.x === undefined || action.y === undefined || action.to_x === undefined || action.to_y === undefined) {
      throw new ActionError("drag requires x, y, to_x and to_y")
    }
    if (lowered.path !== undefined) {
      if (!Array.isArray(lowered.path) || lowered.path.length < 2 || lowered.path.length > 64) {
        throw new ActionError("drag.path must contain 2..64 points")
      }
      action.path = lowered.path.map((point, index) => {
        if (!Array.isArray(point) || point.length !== 2) throw new ActionError(`drag.path[${index}] must be [x, y]`)
        return [coerceInt(point[0], `path[${index}].x`), coerceInt(point[1], `path[${index}].y`)]
      })
    }
  }

  if (["click", "double_click", "right_click", "move"].includes(type) && (action.x === undefined || action.y === undefined)) {
    throw new ActionError(`${type} requires x and y coordinates`)
  }

  if (type === "open_app") {
    const target = optionalString(lowered, "text", "app", "name", "target", "url", "path")
    if (!target) throw new ActionError("open_app requires 'text' (app name, folder, or URL)")
    action.text = target.trim()
  }
  if (type === "type") {
    const text = lowered.text ?? lowered.content
    if (text === undefined || text === null) throw new ActionError("type requires 'text'")
    action.text = String(text)
  }
  if (type === "key") {
    let keys = lowered.keys ?? lowered.key ?? lowered.combo
    if (Array.isArray(keys)) keys = keys.map((key) => String(key).trim()).filter(Boolean).join("+")
    if (keys === undefined || keys === null || String(keys).trim() === "") {
      throw new ActionError('key requires \'keys\' (e.g. "ctrl+c")')
    }
    action.keys = String(keys).trim()
  }
  if (type === "scroll") {
    const amount = optionalInt(lowered, "amount", "clicks", "delta")
    action.amount = amount === undefined || amount === 0 ? 3 : amount
  }
  if (type === "wait") {
    const duration = optionalInt(lowered, "duration_ms", "ms", "duration")
    action.duration_ms = Math.max(0, Math.min(30000, duration === undefined ? 500 : duration))
  }
  if (type === "annotate") {
    let shape = (optionalString(lowered, "shape", "kind") || "circle").toLowerCase()
    if (shape === "box") shape = "rect"
    action.shape = ANNOTATION_SHAPE_SET.has(shape) ? shape as AnnotationShape : "circle"
    action.text = optionalString(lowered, "text", "label")
    action.to_x = optionalInt(lowered, "to_x", "end_x", "x2")
    action.to_y = optionalInt(lowered, "to_y", "end_y", "y2")
    action.ttl_ms = optionalInt(lowered, "ttl_ms", "ttl")
    if (action.shape === "text" && !action.text) throw new ActionError("text annotation requires 'text'")
    if (["circle", "rect", "highlight", "arrow"].includes(action.shape) && (action.x === undefined || action.y === undefined)) {
      throw new ActionError(`${action.shape} annotation requires x and y`)
    }
    if (action.shape === "arrow" && (action.to_x === undefined || action.to_y === undefined)) {
      throw new ActionError("arrow annotation requires to_x and to_y")
    }
  }
  if (type === "done" || type === "ask") action.text = optionalString(lowered, "text", "message", "summary", "question")
  if (type === "noop") action.text = optionalString(lowered, "text", "reason")

  if (dims) {
    action.x = clampX(action.x, dims[0])
    action.y = clampY(action.y, dims[1])
    action.to_x = clampX(action.to_x, dims[0])
    action.to_y = clampY(action.to_y, dims[1])
    if (action.path) action.path = action.path.map(([x, y]) => [clampX(x, dims[0])!, clampY(y, dims[1])!])
  }
  return action
}

function stripTrailingCommas(text: string): string {
  let result = ""
  let quoted = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      result += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') quoted = true
    if (char === ",") {
      let next = index + 1
      while (/\s/.test(text[next] || "")) next += 1
      if (text[next] === "}" || text[next] === "]") continue
    }
    result += char
  }
  return result
}

function jsonCandidates(text: string): string[] {
  const candidates = [text.trim()]
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi
  for (const match of text.matchAll(fence)) if (match[1]?.trim()) candidates.unshift(match[1].trim())
  let start = -1
  let depth = 0
  let quoted = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === "{" && start < 0) start = index
    if (start >= 0 && char === "{") depth += 1
    if (start >= 0 && char === "}") {
      depth -= 1
      if (depth === 0) {
        candidates.push(text.slice(start, index + 1))
        break
      }
    }
  }
  return [...new Set(candidates)]
}

function extractJsonObject(text: unknown): Record<string, unknown> {
  if (typeof text !== "string" || !text.trim()) throw new ActionError("model returned an empty response")
  let lastError: unknown
  for (const candidate of jsonCandidates(text)) {
    for (const source of [candidate, stripTrailingCommas(candidate)]) {
      try {
        const value: unknown = JSON.parse(source)
        if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>
      } catch (error) {
        lastError = error
      }
    }
  }
  throw new ActionError(`model response is not valid JSON (${String(lastError)})`)
}

/** 解析单动作计划。 */
export function parsePlan(text: string, width?: number | ScreenSizeLike, height?: number): ParsedPlan {
  const data = extractJsonObject(text)
  const thought = String(data.thought || data.reasoning || "").trim()
  const message = String(data.message || data.say || "").trim()
  const nested = data.action
  let raw: unknown
  if (nested && typeof nested === "object" && !Array.isArray(nested)) raw = nested
  else if ("type" in data || "action_type" in data) {
    raw = Object.fromEntries(Object.entries(data).filter(([key]) => !["thought", "reasoning", "message", "say"].includes(key)))
  } else throw new ActionError("JSON object must contain an 'action' object (or a 'type' field)")
  return { action: normalizeAction(raw, width, height), thought, message }
}

/** 解析单动作或批量动作计划。 */
export function parsePlans(text: string, width?: number | ScreenSizeLike, height?: number): ParsedPlan[] {
  const data = extractJsonObject(text)
  if (Array.isArray(data.actions)) {
    const thought = String(data.thought || data.reasoning || "").trim()
    const message = String(data.message || data.say || "").trim()
    if (data.actions.length === 0) throw new ActionError("'actions' list is empty")
    return data.actions.map((item, index) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new ActionError(`every entry in 'actions' must be an action object (index ${index})`)
      }
      return { action: normalizeAction(item, width, height), thought, message }
    })
  }
  return [parsePlan(text, width, height)]
}

// 提供与 Python 模块同名的兼容导出，主 API 仍使用 TypeScript 命名风格。
export const model_screen_size = modelScreenSize
export const rescale_action_to_screen = rescaleActionToScreen
export const normalize_action = normalizeAction
export const parse_plan = parsePlan
export const parse_plans = parsePlans
