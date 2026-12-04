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
  readonly username: string | null
  readonly password: string | null
  readonly mail: string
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
  if (authLine.includes('PLAIN')) {
    await command(socket, `AUTH PLAIN ${base64Of(`\u0000${account.username}\u0000${account.password ?? ''}`)}`, [235])
    return
  }
  await command(socket, 'AUTH LOGIN', [334])
  await command(socket, base64Of(account.username ?? ''), [334])
  await command(socket, base64Of(account.password ?? ''), [235])
}

function encodeHeader(text: string): string {
  return `=?UTF-8?B?${base64Of(text)}?=`
}

/** RFC 5321 的点填充：正文里以 `.` 开头的行要再加一个点。 */
function dotStuff(text: string): string {
  return text.split(CRLF).map((line) => (line.startsWith('.') ? `.${line}` : line)).join(CRLF)
}

function buildMessage(account: SmtpAccount, message: SmtpMessage, messageId: string): string {
  const from = account.nickname !== null && account.nickname !== ''
    ? `${encodeHeader(account.nickname)} <${account.mail}>`
    : `<${account.mail}>`
  const encodedBody = base64Of(message.text).replace(/(.{1,76})/g, `$1${CRLF}`).trimEnd()
  const headers = [
    `From: ${from}`,
    `To: <${message.to}>`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedBody,
  ].join(CRLF)
  return dotStuff(headers) + CRLF + '.' + CRLF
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
    socket.once('error', (error) => {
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
    socket.once('error', (error) => {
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
    secure.once('error', (error) => {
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

    if (account.username !== null && account.username !== '') {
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
