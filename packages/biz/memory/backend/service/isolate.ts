/**
 * 秘密隔离：把「可能的凭据」从文本里抽出来，正文只留 `[[secret:<32 hex>]]`。
 *
 * 逐条照搬旧插件 `service/isolate.rs` 的判据与文案（那是它的安全边界，不是风格）：
 *
 * - **赋值形态**（`password: canary`、`api_key="…"`、`密码=…`）→ 抽成秘密；
 * - **私钥块**（`-----BEGIN … PRIVATE KEY-----`）→ 整块抽成秘密；
 * - **Bearer / 已知令牌前缀**（`sk-…`、`ghp_…`、JWT 三段式）→ 抽成秘密；
 * - **URL 里的口令**（`scheme://user:pass@host`）→ 抽成秘密；
 * - **不确定就整段保密暂存**：未识别的 `[[secret:` 引用、不完整的赋值
 *   （`password:` 后面什么都没有）、带空格未加引号的值、多行块标量、
 *   YAML `!!` 标签、单独一行的 32+ 位不透明串、`-----BEGIN` 残块 ——
 *   任何一条成立就把整段换成「[资料已保密暂存，等待补充说明]」，**不做部分披露**。
 *
 * 与旧插件的差异：JS 没有 `regex` 的 lookaround 限制问题，但这里仍只用最朴素的
 * 构造（捕获组 + 回调），因为要逐条对得上 Rust 版的匹配结果 —— 用例就是把
 * Rust 的 7 条测试搬过来的。
 *
 * `allowed` 是「已经由服务端确认过的秘密 ID」：整理结果里引用的 `[[secret:id]]`
 * 不该被当成「未知引用」而触发暂存，`secretIds` 列表里的裸 ID 也不该被抽成新秘密。
 */

export interface IsolatedSecret {
  readonly id: string
  readonly label: string
  readonly value: string
}

export interface Isolation {
  readonly text: string
  readonly secrets: IsolatedSecret[]
  readonly quarantined: boolean
}

const SECRET_REFERENCE = /\[\[secret:([a-f0-9]{32})\]\]/gi

/**
 * 正则**每次现造**，不用模块级 `/g` 常量。
 *
 * `RegExp` 的 `lastIndex` 是对象状态：同一个常量在同一行里被 `matchAll` 用一次、
 * 又在 `test()` 里用一次，调用方永远说不清它停在哪 —— 实测症状是「第一次跑
 * 干净、第二次少抽一个秘密」，而单测每次都是新进程，看起来全绿。
 */
const assignmentPattern = (): RegExp =>
  /(password|passwd|pwd|passphrase|(?:access[_ -]?|refresh[_ -]?)?token|api[_ -]?key|(?:client[_ -]?|app[_ -]?)?secret|secret[_ -]?key|private[_ -]?key|authorization|cookie|密码|口令|密钥|秘钥|令牌)\s*[:=：是为]\s*("(?:[^"\\]|\\.)*"|'[^']*'|[^\s,;，；]+)/gi

const incompleteAssignmentPattern = (): RegExp =>
  /(password|passwd|pwd|token|secret|api[_ -]?key|密码|密钥|秘钥|令牌)\s*[:=：是为]/gi

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g

const BEARER = /\bbearer\s+([A-Za-z0-9._~+/-]+=*)/gi

const KNOWN_TOKENS =
  /(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g

const URL_CREDENTIALS = /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s/@:]+:)([^\s/@]+)(@)/g

const OPAQUE_LINE = /^[A-Za-z0-9_+/=-]{32,}$/

const SECRET_NAMES = [
  'password',
  'passwd',
  'pwd',
  'passphrase',
  'token',
  'apikey',
  'secret',
  'privatekey',
  'authorization',
  'cookie',
  '密码',
  '口令',
  '密钥',
  '秘钥',
  '令牌',
  'accesstoken',
  'refreshtoken',
  'clientsecret',
  'appsecret',
  'secretkey',
] as const

const QUARANTINE_TEXT = '[资料已保密暂存，等待补充说明]'

function normalizedName(name: string): string {
  return [...name].filter((char) => /[\p{L}\p{N}]/u.test(char)).join('').toLowerCase()
}

function secretLabel(name: string): string {
  const normalized = normalizedName(name)
  let best = ''
  for (const item of SECRET_NAMES) {
    if (normalized.endsWith(item) && item.length > best.length) best = item
  }
  return best === '' ? 'secret' : best
}

function sensitive(name: string): boolean {
  const normalized = normalizedName(name)
  return SECRET_NAMES.some((item) => normalized === item || ([...item].length >= 5 && normalized.endsWith(item)))
}

function randomSecretId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** `[[secret:id]]` 之外的部分替换；引用本身原样保留（旧插件 `replace_outside_references`）。 */
function replaceOutsideReferences(text: string, value: string, replacement: string): string {
  if (value === '') return text
  let result = ''
  let position = 0
  for (const match of text.matchAll(SECRET_REFERENCE)) {
    const at = match.index ?? 0
    result += text.slice(position, at).split(value).join(replacement)
    result += match[0]
    position = at + match[0].length
  }
  result += text.slice(position).split(value).join(replacement)
  return result
}

function redact(text: string, secrets: readonly IsolatedSecret[]): string {
  let safe = text
  for (const secret of secrets) safe = replaceOutsideReferences(safe, secret.value, `[[secret:${secret.id}]]`)
  return safe
}

function redactJson(value: unknown, secrets: readonly IsolatedSecret[]): unknown {
  if (Array.isArray(value)) return value.map((item) => redactJson(item, secrets))
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[redact(key, secrets)] = redactJson(item, secrets)
    }
    return out
  }
  if (typeof value === 'string') return redact(value, secrets)
  return value
}

function scalarOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

export function isolate(input: string, allowed: readonly string[] = []): Isolation {
  let checked = input
  for (const id of allowed) checked = checked.split(`[[secret:${id}]]`).join('[protected]')
  let uncertain = checked.includes('[[secret:')

  const secrets: IsolatedSecret[] = []
  const protect = (label: string, value: string): string => {
    if (value.trim() === '') {
      uncertain = true
      return '[protected]'
    }
    if (allowed.some((id) => value === `[[secret:${id}]]`)) return value
    const existing = secrets.find((secret) => secret.value === value)
    if (existing !== undefined) return `[[secret:${existing.id}]]`
    const id = randomSecretId()
    secrets.push({ id, label: secretLabel(label), value })
    return `[[secret:${id}]]`
  }

  const structured = input.trimStart().startsWith('{') || input.trimStart().startsWith('[')
  let parsed: unknown = undefined
  if (structured) {
    try {
      parsed = JSON.parse(input.trim())
    } catch {
      parsed = undefined
    }
  }
  const initial = parsed === undefined
    ? protectText(input, protect, () => { uncertain = true })
    : JSON.stringify(visit(parsed, protect, () => { uncertain = true }, allowed))

  if (structured && parsed === undefined && incompleteAssignmentPattern().test(checked)) {
    uncertain = true
  }

  const ordered = [...secrets].sort((a, b) => [...b.value].length - [...a.value].length)
  let safe: string
  if (structured) {
    try {
      safe = JSON.stringify(redactJson(JSON.parse(initial), ordered))
    } catch {
      safe = redact(initial, ordered)
    }
  } else {
    safe = redact(initial, ordered)
  }
  return { text: uncertain ? QUARANTINE_TEXT : safe, secrets, quarantined: uncertain }
}

function visit(
  value: unknown,
  protect: (label: string, value: string) => string,
  markUncertain: () => void,
  allowed: readonly string[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => visit(item, protect, markUncertain, allowed))
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const next = sensitive(key)
        ? protect(key, scalarOf(item))
        : visit(item, protect, markUncertain, allowed)
      out[protectText(key, protect, markUncertain)] = next
    }
    return out
  }
  if (typeof value === 'string' && allowed.includes(value)) return value
  if (typeof value === 'string') return protectText(value, protect, markUncertain)
  return value
}

function protectText(
  text: string,
  protect: (label: string, value: string) => string,
  markUncertain: () => void,
): string {
  let result = ''
  let position = 0
  for (const match of text.matchAll(SECRET_REFERENCE)) {
    const at = match.index ?? 0
    result += protectPlainText(text.slice(position, at), protect, markUncertain)
    result += match[0]
    position = at + match[0].length
  }
  result += protectPlainText(text.slice(position), protect, markUncertain)

  const remaining = result.replace(SECRET_REFERENCE, '[protected]')
  if (remaining.split('\n').some((line) => OPAQUE_LINE.test(line.trim())) || remaining.includes('-----BEGIN')) {
    markUncertain()
  }
  for (const assignment of remaining.matchAll(incompleteAssignmentPattern())) {
    const end = (assignment.index ?? 0) + assignment[0].length
    if (!remaining.slice(end).trimStart().startsWith('[protected]')) markUncertain()
  }
  return result
}

function protectPlainText(
  text: string,
  protect: (label: string, value: string) => string,
  markUncertain: () => void,
): string {
  let next = text.replace(PRIVATE_KEY, (match) => protect('private_key', match))

  const assignment = assignmentPattern()
  next = next.replace(assignment, (match, name: string, raw: string, offset: number) => {
    const end = offset + match.length
    const tail = next.slice(end).split(/[\n,;，；]/)[0] ?? ''
    const trimmedTail = tail.trim()
    if (!raw.startsWith('"') && !raw.startsWith("'") && trimmedTail !== '') {
      // 值后面还有内容 → 可能截断了真正的值（`password: canary has spaces`）。
      if (!assignmentPattern().test(trimmedTail)) markUncertain()
    }
    let value: string
    if (raw.startsWith('"')) {
      try {
        value = JSON.parse(raw) as string
      } catch {
        markUncertain()
        value = raw
      }
    } else {
      value = raw.replace(/^'+|'+$/g, '')
    }
    if (value === '' || ['|', '>', '|-', '|+', '>-', '>+'].includes(value) || value.startsWith('!!')) {
      markUncertain()
    }
    return `${name}: ${protect(name, value)}`
  })

  next = next.replace(BEARER, (_match, token: string) => `Bearer ${protect('authorization', token)}`)
  next = next.replace(URL_CREDENTIALS, (_match, prefix: string, password: string, at: string) =>
    `${prefix}${protect('url_password', password)}${at}`)
  next = next.replace(KNOWN_TOKENS, (match) => protect('token', match))
  return next
}

/** 整段秘密用途说明（「上一条是密码」）—— 只有这句话能解除保密暂存。 */
export function secretLabelOfExplanation(explanation: string): string | null {
  if ([...explanation].length > 100) return null
  const pattern =
    /^(?:上一条|上一段|刚才那段|上面那段)(?:内容|资料)?(?:全部|整个|都是|是|为|就是|都属于)+\s*(密码|口令|密钥|秘钥|令牌|token|password|api key|private key)[。.!！]?$/i
  const match = pattern.exec(explanation.trim())
  const label = match?.[1]
  return label === undefined ? null : label.toLowerCase()
}

/** 收件标题：JSON 取已知字段，纯文本取第一行；秘密引用替换成 `[保密字段]`。 */
export function sourceTitleOf(text: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) {
    try {
      const object = JSON.parse(trimmed) as Record<string, unknown>
      for (const key of ['title', 'project', 'website', 'name', '项目', '标题', '网站']) {
        const value = object[key]
        if (typeof value === 'string' && value !== '' && !value.includes('[[secret:')) {
          return [...value].slice(0, 100).join('')
        }
      }
      return '账号与资料'
    } catch {
      // 非法 JSON 按纯文本处理。
    }
  }
  const first = text.split('\n').find((line) => line.trim() !== '')
  if (first === undefined) return '新资料'
  const redacted = first.replace(/\[\[secret:[a-f0-9]{32}\]\]/gi, '[保密字段]')
  const value = [...redacted].slice(0, 100).join('')
  return value === '' ? '新资料' : value
}

/** `[[wiki 链接]]` 的提取（截图/预览用）。 */
export function wikiLinksOf(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(/\[\[([^[\]\n]{1,160})\]\]/g)) {
    const value = (match[1] ?? '').split('|')[0]?.trim() ?? ''
    if (value !== '' && !value.startsWith('secret:')) out.push(value)
    if (out.length === 40) break
  }
  return out
}
