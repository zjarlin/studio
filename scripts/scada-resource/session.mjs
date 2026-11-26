/**
 * tool.savehmi.com 会话工具：cookie jar + 带 jar 的请求。
 *
 * 站点把会话拆成三段 Cookie：
 * - `hmi_did`  设备标识，登录 403 newdevice 时就下发，**ticket 绑它**，丢了 ticket 就作废
 * - `hmi_csrf` CSRF 标记，任何页面请求都会下发
 * - 会话 cookie（登录/短信验证成功后才有）
 *
 * jar 落在状态文件里（权限 600），login.mjs / fetch.mjs 共用。
 */
import fs from 'node:fs'

export const ORIGIN = 'https://tool.savehmi.com'
export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
export const COOKIE_FILE = process.env.SAVEHMI_COOKIE_FILE ?? '/tmp/savehmi.cookie'
export const STATE_FILE = process.env.SAVEHMI_STATE_FILE ?? '/tmp/savehmi.login.json'

export function readJar() {
  if (!fs.existsSync(COOKIE_FILE)) return {}
  const text = fs.readFileSync(COOKIE_FILE, 'utf8').trim()
  if (!text) return {}
  const jar = {}
  for (const part of text.split(';')) {
    const idx = part.indexOf('=')
    if (idx > 0) jar[part.slice(0, idx).trim()] = part.slice(idx + 1).trim()
  }
  return jar
}

export function writeJar(jar) {
  const text = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')
  fs.writeFileSync(COOKIE_FILE, `${text}\n`, { mode: 0o600 })
  return Object.keys(jar)
}

/** 把响应里的 Set-Cookie 合并进 jar，返回新的 jar（不落盘，便于组合调用）。 */
export function mergeJar(jar, res) {
  const next = { ...jar }
  for (const raw of res.headers.getSetCookie?.() ?? []) {
    const [pair, ...attrs] = raw.split(';')
    const idx = pair.indexOf('=')
    if (idx <= 0) continue
    const name = pair.slice(0, idx).trim()
    const value = pair.slice(idx + 1).trim()
    if (attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '') delete next[name]
    else next[name] = value
  }
  return next
}

export const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')

/** 带 jar 的请求；返回 { res, jar }，jar 已合并本次 Set-Cookie。 */
export async function call(route, { jar = {}, method = 'GET', payload } = {}) {
  const headers = { 'user-agent': UA, accept: 'application/json, text/plain, */*', origin: ORIGIN, referer: `${ORIGIN}/` }
  const cookie = cookieHeader(jar)
  if (cookie) headers.cookie = cookie
  if (payload !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${ORIGIN}${route}`, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
    redirect: 'follow',
  })
  return { res, jar: mergeJar(jar, res) }
}

export function readState() {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {}
}

export function writeState(value) {
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
}
