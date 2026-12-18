/**
 * 与宿主无关的动作安全分类器。
 *
 * 这里仅检查动作声明及宿主传入的上下文，不执行动作、不访问系统 API，
 * 也不假设动作一定来自某一种桌面自动化实现。
 */

export type SafetyPolicyName = "strict" | "balanced" | "permissive" | "guide"
export type SafetyDecision = "allow" | "confirm" | "block"
export type SafetyCategory =
  | "benign"
  | "destructive"
  | "external"
  | "financial"
  | "system"
  | "sensitive_app"
  | "catastrophic"
  | "strict"
  | "guide_readonly"

export interface ActionLike {
  type: string
  [key: string]: unknown
}

export interface SafetyContext {
  pointContext?: string
  activeWindow?: string
  screenSize?: readonly [number, number]
  label?: string
}

export interface SafetyClassification {
  category: SafetyCategory
  categories: readonly SafetyCategory[]
  matches: readonly string[]
  text: string
  catastrophic: boolean
}

export interface SafetyVerdict {
  decision: SafetyDecision
  category: SafetyCategory
  reason: string
  classification?: SafetyClassification
  confirmed?: boolean
  confirmationToken?: ConfirmationToken
  toJSON?: () => Record<string, unknown>
}

export interface EvaluateActionOptions extends SafetyContext {
  policy?: SafetyPolicyName
  confirmationToken?: ConfirmationToken
  now?: number
}

export interface ConfirmationTokenOptions {
  ttlMs?: number
  now?: number
  nonce?: string
}

export interface ConfirmationToken {
  value: string
  actionSummary: string
  actionHash: string
  category: SafetyCategory
  createdAt: number
  expiresAt: number
  nonce: string
}

export interface SafetyAsyncOptions extends EvaluateActionOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export interface ConfirmationRequest {
  action: ActionLike
  verdict: SafetyVerdict
  signal?: AbortSignal
}

export type ConfirmationProvider = (request: ConfirmationRequest) => Promise<boolean>

const CATEGORY_PATTERNS: ReadonlyArray<readonly [SafetyCategory, RegExp]> = [
  ["destructive", /\b(delete|remove|erase|wipe|trash|format|overwrite|uninstall|reset|clear\s+all|destroy|drop\s+(?:table|database))\b|删(?:除|掉|库)|清空|格式化|卸载|重置/iu],
  ["external", /\b(send|submit|post|publish|email|e-mail|share|reply|comment|tweet|invite|apply|star)\b|\b(?:send|reply|forward|post)\s+(?:a\s+|the\s+)?message\b|发送|提交|发布|转发|回复|发消息|分享/iu],
  ["financial", /\b(pay|payment|purchase|buy|checkout|order|transfer|wire|subscribe|donate|bid)\b|支付|付款|购买|下单|转账|充值|订阅/iu],
  ["system", /\b(shutdown|shut\s*down|restart|reboot|sleep|log\s*out|lock\s+screen|install|grant\s+access|permissions?|kill\s+process)\b|关机|重启|注销|锁屏|安装|授权/iu],
]

const BLOCK_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/(?:\s|\*|$)/iu, "recursive root deletion"],
  [/\b(?:mkfs|fdisk|diskpart)\b/iu, "disk formatting command"],
  [/\bformat\s+[a-z]:/iu, "drive format command"],
  [/\bdel\s+\/(?:f|s|q)\b.*\\/iu, "recursive Windows delete"],
  [/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/iu, "fork bomb"],
  [/\bshutdown\s+(?:\/s|-h|-P|now)\b/iu, "system shutdown command"],
  [/\bDROP\s+(?:DATABASE|TABLE)\b/iu, "destructive SQL statement"],
]

const TYPED_RISKY = /\b(?:rm\s+-rf|rm\s+-fr|del\s+\/[fsq]|rd\s+\/s|rmdir\s+\/s|shutdown|reboot|reg\s+delete|git\s+push\s+--force|git\s+reset\s+--hard|chmod\s+777|curl\s+[^|]*\|\s*(?:ba)?sh)\b|关机|重启|强制推送|删除整个/iu
const RM_COMMAND_PATTERN = /\brm\s+([^\n;&|]+)/giu
const KEY_RISK = /^(?:alt\+f4|(?:ctrl|control)\+alt\+(?:delete|del)|win\+l|cmd\+q|super\+l|win\+r)$/iu
const SENSITIVE_APP_PATTERN = /1password|bitwarden|dashlane|lastpass|nordpass|proton\s*pass|keychain|passwords|terminal|iterm|warp|kitty|wezterm|ghostty|alacritty|powershell|pwsh|cmd\.exe|command prompt|windows terminal|\bwsl\b|system settings|system preferences|regedit|\buac\b|credential manager|密码|终端|系统设置|注册表/iu
const NEVER_ASK = new Set(["move", "scroll", "wait", "annotate", "done", "ask", "noop"])
const POINTER_ACTIONS = new Set(["click", "double_click", "right_click", "drag"])
const GUIDE_BLOCKED_INPUTS = new Set(["click", "double_click", "right_click", "drag", "type", "key", "scroll", "open_app"])

function asText(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function actionText(action: ActionLike, context: SafetyContext = {}): string {
  return [
    action.type,
    asText(action.text),
    asText(action.label),
    asText(action.name),
    asText(action.description),
    context.pointContext ?? "",
    context.label ?? "",
    context.activeWindow ?? "",
  ].filter(Boolean).join(" ")
}

function rmCommands(text: string): Array<{ recursive: boolean; force: boolean; operands: string[] }> {
  const result: Array<{ recursive: boolean; force: boolean; operands: string[] }> = []
  for (const match of text.matchAll(RM_COMMAND_PATTERN)) {
    let recursive = false
    let force = false
    const operands: string[] = []
    for (const token of (match[1] ?? "").split(/\s+/u)) {
      const normalized = token.toLowerCase()
      if (normalized === "--") continue
      if (normalized.startsWith("--")) {
        if (normalized === "--recursive") recursive = true
        if (normalized === "--force") force = true
      } else if (normalized.startsWith("-") && normalized.length > 1) {
        recursive ||= normalized.slice(1).includes("r")
        force ||= normalized.slice(1).includes("f")
      } else if (token) {
        operands.push(token.replace(/^['"]|['"]$/gu, ""))
      }
    }
    result.push({ recursive, force, operands })
  }
  return result
}

function matchedCategories(text: string): { categories: SafetyCategory[]; matches: string[] } {
  const categories: SafetyCategory[] = []
  const matches: string[] = []
  for (const [category, pattern] of CATEGORY_PATTERNS) {
    const match = text.match(pattern)
    if (match) {
      categories.push(category)
      matches.push(match[0].trim().toLowerCase())
    }
  }
  return { categories, matches }
}

/** 返回动作在声明、文本和上下文中的风险类别，便于审计和 UI 展示。 */
export function classifyAction(action: ActionLike, context: SafetyContext = {}): SafetyClassification {
  const text = actionText(action, context)
  const matches = matchedCategories(text)
  const catastrophic = BLOCK_PATTERNS.some(([pattern]) => pattern.test(asText(action.text)))
    || rmCommands(asText(action.text)).some(({ recursive, operands }) => recursive && operands.some((item) => item === "/" || item === "/*"))
  const categories: SafetyCategory[] = catastrophic
    ? ["catastrophic", ...matches.categories]
    : [...matches.categories]
  return {
    category: categories[0] ?? "benign",
    categories,
    matches: matches.matches,
    text,
    catastrophic,
  }
}

function stableValue(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined"
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`
  const object = value as Record<string, unknown>
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableValue(object[key])}`).join(",")}}`
}

function actionSummary(action: ActionLike): string {
  return stableValue(action)
}

function hashText(text: string): string {
  // FNV-1a 适合做同步摘要；真正的不可预测性由确认 token 的 nonce 提供。
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

function randomNonce(): string {
  const cryptoObject = globalThis.crypto
  if (cryptoObject?.getRandomValues) {
    const bytes = new Uint8Array(16)
    cryptoObject.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

function tokenCategory(category: SafetyCategory | SafetyVerdict): SafetyCategory {
  return typeof category === "string" ? category : category.category
}

/** 创建绑定动作摘要、风险类别、时间窗口和随机 nonce 的确认 token。 */
export function createConfirmationToken(
  action: ActionLike,
  category: SafetyCategory | SafetyVerdict = "destructive",
  options: ConfirmationTokenOptions = {},
): ConfirmationToken {
  const createdAt = options.now ?? Date.now()
  const ttlMs = Number.isFinite(options.ttlMs) ? Math.max(0, options.ttlMs ?? 0) : 5 * 60 * 1000
  const summary = actionSummary(action)
  const nonce = options.nonce ?? randomNonce()
  const selectedCategory = tokenCategory(category)
  return {
    value: `${selectedCategory}.${hashText(summary)}.${createdAt}.${nonce}`,
    actionSummary: summary,
    actionHash: hashText(summary),
    category: selectedCategory,
    createdAt,
    expiresAt: createdAt + ttlMs,
    nonce,
  }
}

/** 校验 token 是否仍在有效期内，并且确实对应当前动作和风险类别。 */
export function verifyConfirmationToken(
  token: ConfirmationToken | null | undefined,
  action: ActionLike,
  category?: SafetyCategory | SafetyVerdict,
  options: { now?: number } = {},
): boolean {
  if (!token || !token.value || !token.nonce) return false
  const now = options.now ?? Date.now()
  if (!Number.isFinite(token.createdAt) || !Number.isFinite(token.expiresAt) || now < token.createdAt || now > token.expiresAt) return false
  const summary = actionSummary(action)
  const expectedCategory = category === undefined ? token.category : tokenCategory(category)
  return token.category === expectedCategory
    && token.actionSummary === summary
    && token.actionHash === hashText(summary)
    && token.value === `${token.category}.${token.actionHash}.${token.createdAt}.${token.nonce}`
}

function verdict(
  decision: SafetyDecision,
  category: SafetyCategory,
  reason: string,
  classification?: SafetyClassification,
  confirmed = false,
): SafetyVerdict {
  const result: SafetyVerdict = { decision, category, reason, classification, confirmed }
  result.toJSON = () => ({
    decision: result.decision,
    category: result.category,
    reason: result.reason,
    confirmed: result.confirmed ?? false,
  })
  return result
}

/** 在 Guide 模式下将输入动作降级为可展示的标注动作。 */
export function downgradeForGuide(
  action: ActionLike,
  screenSize: readonly [number, number] = [1280, 800],
): ActionLike {
  if (!GUIDE_BLOCKED_INPUTS.has(action.type)) return action
  const width = Math.max(1, Math.trunc(screenSize[0] || 1))
  const height = Math.max(1, Math.trunc(screenSize[1] || 1))
  const x = typeof action.x === "number" ? action.x : Math.floor(width / 2)
  const y = typeof action.y === "number" ? action.y : Math.floor(height * 0.4)
  if (action.type === "drag" && typeof action.to_x === "number" && typeof action.to_y === "number") {
    return { type: "annotate", shape: "arrow", x, y, to_x: action.to_x, to_y: action.to_y, text: asText(action.label) || action.type }
  }
  if (["click", "double_click", "right_click"].includes(action.type) && typeof action.x === "number" && typeof action.y === "number") {
    return { type: "annotate", shape: "circle", x, y, text: asText(action.label) || action.type }
  }
  return { type: "annotate", shape: "text", x, y, text: `Guide: ${asText(action.label) || action.type}` }
}

/** 根据策略评估动作；灾难命令始终优先于确认和其他上下文。 */
export function evaluateAction(action: ActionLike, options: EvaluateActionOptions = {}): SafetyVerdict {
  const policy = options.policy ?? "balanced"
  const context: SafetyContext = options
  const classification = classifyAction(action, context)
  const type = action.type.toLowerCase()

  if (policy === "guide" && GUIDE_BLOCKED_INPUTS.has(type)) {
    return verdict("block", "guide_readonly", `Action '${type}' is blocked in read-only Guide mode.`, classification)
  }
  if (classification.catastrophic) {
    return verdict("block", "catastrophic", "A catastrophic command is never allowed to be typed.", classification)
  }
  if (options.activeWindow && ["click", "double_click", "right_click", "drag", "type", "key"].includes(type)
    && SENSITIVE_APP_PATTERN.test(options.activeWindow) && policy !== "permissive") {
    const candidate = verdict("confirm", "sensitive_app", "The active window looks sensitive and requires confirmation.", classification)
    if (options.confirmationToken && verifyConfirmationToken(options.confirmationToken, action, candidate.category, { now: options.now })) {
      candidate.decision = "allow"
      candidate.confirmed = true
      candidate.confirmationToken = options.confirmationToken
    }
    return candidate
  }

  let category: SafetyCategory | undefined
  if (type === "type" && asText(action.text)) {
    if (TYPED_RISKY.test(asText(action.text)) || rmCommands(asText(action.text)).some(({ recursive, force }) => recursive && force)) category = "destructive"
  }
  if (!category && POINTER_ACTIONS.has(type)) category = classification.categories[0]
  if (!category && type === "key" && KEY_RISK.test(asText(action.keys).replace(/\s+/gu, "").toLowerCase())) category = "system"
  if (category === "catastrophic") category = "destructive"

  if (!category && type === "type" && policy === "strict") category = "strict"
  if (!category && type === "key" && policy === "strict") category = "strict"
  if (!category && POINTER_ACTIONS.has(type) && policy === "strict") category = "strict"
  if (!category && NEVER_ASK.has(type)) return verdict("allow", "benign", "This action is read-only or observational.", classification)
  if (!category) return verdict("allow", "benign", "No confirmation is required for this action.", classification)

  const permissiveMayAllow = policy === "permissive" && (category === "external" || category === "system")
  if (permissiveMayAllow) return verdict("allow", category, "The permissive policy allows this category.", classification)

  const candidate = verdict("confirm", category, `This action requires confirmation because it is ${category}.`, classification)
  if (options.confirmationToken && verifyConfirmationToken(options.confirmationToken, action, category, { now: options.now })) {
    candidate.decision = "allow"
    candidate.confirmed = true
    candidate.confirmationToken = options.confirmationToken
  }
  return candidate
}

export class SafetyPolicy {
  readonly policy: SafetyPolicyName

  constructor(policy: SafetyPolicyName = "balanced") {
    this.policy = ["strict", "balanced", "permissive", "guide"].includes(policy) ? policy : "balanced"
  }

  assess(action: ActionLike, context: SafetyContext = {}): SafetyVerdict {
    return evaluateAction(action, { ...context, policy: this.policy })
  }

  static summary(policy: SafetyPolicyName): string {
    return {
      strict: "Ask before every click, drag, keystroke and typed action.",
      balanced: "Ask before sending, deleting, paying and system-changing actions; block catastrophic commands.",
      permissive: "Ask only before destructive and financial actions; block catastrophic commands.",
      guide: "Block desktop input and keep the session read-only.",
    }[policy]
  }

  summary(): string {
    return SafetyPolicy.summary(this.policy)
  }
}

export class SafetyAbortError extends Error {
  constructor(message = "Safety operation aborted") {
    super(message)
    this.name = "AbortError"
  }
}

export class SafetyTimeoutError extends Error {
  constructor(message = "Safety operation timed out") {
    super(message)
    this.name = "SafetyTimeoutError"
  }
}

/** 对需要宿主确认的异步流程提供统一的 AbortSignal/超时边界。 */
export async function evaluateActionAsync(
  action: ActionLike,
  options: SafetyAsyncOptions & { confirm?: ConfirmationProvider } = {},
): Promise<SafetyVerdict> {
  const initial = evaluateAction(action, options)
  if (initial.decision !== "confirm" || !options.confirm) return initial
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const parentAbort = (): void => controller.abort(options.signal?.reason)
  if (options.signal) {
    if (options.signal.aborted) throw new SafetyAbortError()
    options.signal.addEventListener("abort", parentAbort, { once: true })
  }
  if (options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs >= 0) {
    timer = setTimeout(() => controller.abort(new SafetyTimeoutError()), options.timeoutMs)
  }
  try {
    const confirmation = options.confirm({ action, verdict: initial, signal: controller.signal })
    const accepted = await new Promise<boolean>((resolve, reject) => {
      let settled = false
      const finish = (callback: () => void): void => {
        if (settled) return
        settled = true
        controller.signal.removeEventListener("abort", onAbort)
        callback()
      }
      const onAbort = (): void => {
        const reason = controller.signal.reason
        finish(() => reject(reason instanceof SafetyTimeoutError ? reason : new SafetyAbortError()))
      }
      controller.signal.addEventListener("abort", onAbort, { once: true })
      confirmation.then((value) => finish(() => resolve(value)), (error: unknown) => finish(() => reject(error)))
      if (controller.signal.aborted) onAbort()
    })
    if (!accepted) return initial
    return { ...initial, decision: "allow", confirmed: true }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    options.signal?.removeEventListener("abort", parentAbort)
  }
}
