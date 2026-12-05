/**
 * 精简 SMTP 客户端：零外部依赖，支持隐式 TLS（465）、STARTTLS（587）、
 * AUTH PLAIN / AUTH LOGIN、UTF-8 主题与正文。
 *
 * 为什么不用 nodemailer：宿主根 `bun.lock` 是唯一锁文件，新增依赖需要用户终端
 * 重跑 `bun install`，否则 CI 的 `--frozen-lockfile` 直接失败；而
 * `system_mail_account` 里本来就只有 host/port/ssl/starttls/username/password
 * 这六个标准 SMTP 参数，Bun 完整实现了 `node:net` / `node:tls`，自己发一封
 * 纯文本告警邮件不需要第三方库。
 *
 * 只发 text/plain 单收件人，不处理附件、抄送、HTML、8BITMIME —— 告警通知
 * 用不到，少一条分支就少一个在生产环境解释不清的行为。
 */
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import { randomUUID } from 'node:crypto'

const CRLF = '\r\n'
const TIMEOUT_MS = 15_000

export interface SmtpAccount {
  readonly host: string
  readonly port: number
  readonly sslEnable: boolean
  readonly starttlsEnable: boolean
  /**
   * SMTP 认证用户名：**固定取账号的邮箱字段原值**（`account.mail`）。
   * 163 / QQ / 大多数国内邮箱的 AUTH 用户名就是完整邮箱地址，不是短名；
   * 这里保留字段是为了让调用方显式传入同一份值，避免两处各填一份漂移。
   */
  readonly username: string | null
  readonly password: string | null
  /** 发件邮箱，同时是 SMTP 认证用户名与 MAIL FROM 的权威来源。 */
  readonly mail: string
  /** 发件人显示名（From 头里的名字），与认证用户名无关。 */
  readonly nickname: string | null
}

export interface SmtpMessage {
  readonly to: string
  readonly subject: string
  readonly text: string
}

export interface SmtpResult {
  readonly messageId: string
  readonly response: string
}

interface SmtpReply {
  readonly code: number
  readonly lines: readonly string[]
}

type Transport = Socket | TLSSocket

/** 读一条（可能是多行的）SMTP 响应：末行形如 `250 OK`，续行形如 `250-AUTH ...`。 */
function readReply(socket: Transport): Promise<SmtpReply> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const cleanup = () => {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('close', onClose)
    }
    const onData = (chunk: Buffer | string) => {
      buffer += String(chunk)
      if (!buffer.endsWith(CRLF)) return
      const lines = buffer.split(CRLF).filter((line) => line !== '')
      const last = lines[lines.length - 1]
      if (last === undefined || !/^\d{3} /.test(last)) return
      cleanup()
      resolve({ code: Number(last.slice(0, 3)), lines })
    }
    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }
    const onClose = () => {
      cleanup()
      reject(new Error('SMTP 连接在对端响应前关闭'))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`SMTP 响应超时（${TIMEOUT_MS / 1000}s）`))
    }, TIMEOUT_MS)
    socket.on('data', onData)
    socket.on('error', onError)
    socket.on('close', onClose)
  })
}

/** 先挂监听再写命令：响应比分片更早到达也不会丢。 */
async function command(socket: Transport, line: string, expected: readonly number[]): Promise<SmtpReply> {
  const pending = readReply(socket)
  socket.write(line + CRLF)
  const reply = await pending
  if (!expected.includes(reply.code)) {
    throw new Error(`SMTP ${line.split(' ')[0]} 返回 ${reply.code}：${reply.lines.join(' | ')}`)
  }
  return reply
}

function capabilitiesOf(reply: SmtpReply): string[] {
  return reply.lines.slice(1).map((line) => line.replace(/^\d{3}-/, '').toUpperCase())
}

async function ehlo(socket: Transport, host: string): Promise<string[]> {
  const reply = await command(socket, `EHLO ${host}`, [250])
  return capabilitiesOf(reply)
}

function base64Of(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64')
}

async function authenticate(socket: Transport, caps: readonly string[], account: SmtpAccount): Promise<void> {
  const authLine = caps.find((line) => line.startsWith('AUTH'))
  if (authLine === undefined) {
    throw new Error('SMTP 服务器未声明 AUTH，但账号配置了用户名（拒绝明文发送凭据）')
  }
  // 认证用户名一律用邮箱字段原值（account.mail）：163 / QQ 等国内邮箱的
  // SMTP 登录名就是完整邮箱地址，不能用简短用户名，否则服务端回 550/535。
  // account.username 只作发件人显示名的候选，不参与 AUTH。
  const authUser = account.mail
  if (authLine.includes('PLAIN')) {
    await command(socket, `AUTH PLAIN ${base64Of(`\u0000${authUser}\u0000${account.password ?? ''}`)}`, [235])
    return
  }
  await command(socket, 'AUTH LOGIN', [334])
  await command(socket, base64Of(authUser), [334])
  await command(socket, base64Of(account.password ?? ''), [235])
}

function encodeHeader(text: string): string {
  return `=?UTF-8?B?${base64Of(text)}?=`
}

/** RFC 5321 的点填充：正文里以 `.` 开头的行要再加一个点。 */
function dotStuff(text: string): string {
  return text.split(CRLF).map((line) => (line.startsWith('.') ? `.${line}` : line)).join(CRLF)
}

/** 富文本编辑器产出的 content 是 HTML；告警文案也可能是纯文本，按标签判定走哪条分支。 */
function looksLikeHtml(text: string): boolean {
  return /<\/?[a-zA-Z][^>]*>/.test(text)
}

/** 把 HTML 富文本剥成可读纯文本，供 multipart/alternative 的 text/plain 部分使用。 */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 按 76 列折行（base64 每行的 RFC 2045 上限）。 */
function base64Body(text: string): string {
  return base64Of(text).replace(/(.{1,76})/g, `$1${CRLF}`).trimEnd()
}

function buildMessage(account: SmtpAccount, message: SmtpMessage, messageId: string): string {
  const from = account.nickname !== null && account.nickname !== ''
    ? `${encodeHeader(account.nickname)} <${account.mail}>`
    : `<${account.mail}>`
  const headers = [
    `From: ${from}`,
    `To: <${message.to}>`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
  ]
  if (!looksLikeHtml(message.text)) {
    headers.push('Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64')
    return dotStuff(headers.join(CRLF) + CRLF + CRLF + base64Body(message.text)) + CRLF + '.' + CRLF
  }
  // 富文本：multipart/alternative 同时给 HTML 版（客户端渲染段落/换行）与纯文本版
  // （剥掉标签）。boundary 用唯一后缀，避免正文里恰好出现同样字符串把分片截断。
  const boundary = `----=_Notify_${messageId.replace(/[^A-Za-z0-9]/g, '')}`
  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`)
  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Body(htmlToPlainText(message.text)),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Body(message.text),
    `--${boundary}--`,
  ].join(CRLF)
  return dotStuff(headers.join(CRLF) + CRLF + CRLF + parts) + CRLF + '.' + CRLF
}

function openPlain(host: string, port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host, port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`SMTP 连接超时：${host}:${port}`))
    }, TIMEOUT_MS)
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.setTimeout(0)
      resolve(socket)
    })
    socket.once('error', (error: Error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

function openTls(host: string, port: number): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ host, port, servername: host })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`SMTP TLS 连接超时：${host}:${port}`))
    }, TIMEOUT_MS)
    socket.once('secureConnect', () => {
      clearTimeout(timer)
      socket.setTimeout(0)
      resolve(socket)
    })
    socket.once('error', (error: Error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/** 明文连接上升级 TLS；升级后必须重新 EHLO（能力集会变）。 */
function upgrade(socket: Socket, host: string): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({ socket, servername: host })
    const timer = setTimeout(() => {
      secure.destroy()
      reject(new Error(`SMTP STARTTLS 升级超时：${host}`))
    }, TIMEOUT_MS)
    secure.once('secureConnect', () => {
      clearTimeout(timer)
      secure.setTimeout(0)
      resolve(secure)
    })
    secure.once('error', (error: Error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/** 真正把邮件交给 SMTP 服务器；失败抛 Error，由调用方写发送记录与回执。 */
export async function sendSmtpMail(account: SmtpAccount, message: SmtpMessage): Promise<SmtpResult> {
  let socket: Transport = account.sslEnable
    ? await openTls(account.host, account.port)
    : await openPlain(account.host, account.port)
  try {
    const greeting = await readReply(socket)
    if (greeting.code !== 220) {
      throw new Error(`SMTP 欢迎语异常 ${greeting.code}：${greeting.lines.join(' | ')}`)
    }
    let caps = await ehlo(socket, account.host)

    if (!account.sslEnable && account.starttlsEnable) {
      if (!caps.includes('STARTTLS')) {
        throw new Error('SMTP 服务器不支持 STARTTLS，已按账号配置拒绝明文发送')
      }
      await command(socket, 'STARTTLS', [220])
      socket = await upgrade(socket as Socket, account.host)
      caps = await ehlo(socket, account.host)
    }

    // 有密码就认证：认证用户名固定用 account.mail（必然存在），
    // 不再受 username 是否填写影响 —— 有的账号只填邮箱 + 授权码，username 留空。
    if (account.password !== null && account.password !== '') {
      await authenticate(socket, caps, account)
    }
    await command(socket, `MAIL FROM:<${account.mail}>`, [250])
    await command(socket, `RCPT TO:<${message.to}>`, [250, 251])
    await command(socket, 'DATA', [354])

    const messageId = `<${randomUUID()}@${account.host}>`
    const pending = readReply(socket)
    socket.write(buildMessage(account, message, messageId))
    const accepted = await pending
    if (accepted.code !== 250) {
      throw new Error(`SMTP 拒收邮件 ${accepted.code}：${accepted.lines.join(' | ')}`)
    }
    // QUIT 只做礼貌收尾，失败不影响这封邮件已被服务器接受的事实。
    try {
      await command(socket, 'QUIT', [221])
    } catch {
      // ignore
    }
    return { messageId, response: accepted.lines.join(' | ') }
  } finally {
    socket.end()
  }
}
