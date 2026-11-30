/**
 * OPC UA 证书信任列表的落地（Node/Bun 半边）。
 *
 * 阶段 1 里未配置信任证书时由 OPCUACertificateManager 自动接受服务端证书；
 * 阶段 2 把 `trust-certificates` / `client-keystore` 的 `cert://` 引用真正兑现：
 * - `trust-certificates`：把引用里的 PEM 证书写进本会话 PKI 的 `trusted/certs/`，
 *   并关闭自动接受——服务端证书不在列表里就建链失败，绝不静默放行。
 * - `client-keystore`：把引用里的 PEM 私钥/证书写进 `own/private` 与 `own/certs`。
 * - `trust-all`：显式保留自动接受（仅限隔离测试环境）。
 *
 * 只 import 细粒度包 + node:fs/promises，不碰 umbrella `node-opcua`。
 * 字节的来源是可注入的 `OpcUaCertificateStore`（宿主实现：加密入库），本协议包
 * 不依赖 platform-db，保持单向依赖 device-client-ts 的边界。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  isCertificateReference,
  type OpcUaCertificateStore,
} from '../shared/certificate-store.ts'
import type { OpcUaSecuritySettings } from '../shared/security-settings.ts'

/** 一段 PEM 块：标签（CERTIFICATE / PRIVATE KEY / RSA PRIVATE KEY…）+ base64 载荷。 */
interface PemBlock {
  readonly label: string
  readonly body: string
}

const PEM_LINE = /^-----BEGIN ([A-Z0-9 ]+)-----$/

/** 解析 PEM 文本里的所有块；无块返回空数组（DER 字节不支持，明确报错在调用方）。 */
export function parsePemBlocks(text: string): readonly PemBlock[] {
  const blocks: PemBlock[] = []
  const lines = text.split(/\r?\n/)
  let label: string | undefined
  let body: string[] = []
  for (const line of lines) {
    const open = PEM_LINE.exec(line.trim())
    if (open !== null && label === undefined) {
      label = open[1]!
      body = []
      continue
    }
    if (line.trim().startsWith('-----END ') && label !== undefined) {
      blocks.push({ label, body: body.join('') })
      label = undefined
      body = []
      continue
    }
    if (label !== undefined && line.trim() !== '') body.push(line.trim())
  }
  return blocks
}

function pemOf(block: PemBlock): string {
  const wrapped = block.body.replace(/(.{64})/g, '$1\n').replace(/\n$/, '')
  return `-----BEGIN ${block.label}-----\n${wrapped}\n-----END ${block.label}-----\n`
}

/**
 * 把连接串里配置的证书引用加载到会话 PKI 目录，返回该目录给 OPCUACertificateManager。
 *
 * @param store 凭证存储端口；未注入时无法兑现 cert:// 引用，直接报错而非降级。
 * @returns 已写好 trusted/own 证书的 rootFolder（始终是真实绝对路径）。
 */
export async function preparePki(
  settings: OpcUaSecuritySettings,
  store: OpcUaCertificateStore | undefined,
  fallbackRoot: () => string,
): Promise<{ readonly rootFolder: string; readonly automaticallyAccept: boolean }> {
  const keystoreRef = settings.clientKeystore
  const trustRef = settings.trustCertificates
  const hasCertRef =
    (keystoreRef !== undefined && isCertificateReference(keystoreRef)) ||
    (trustRef !== undefined && isCertificateReference(trustRef))
  if (hasCertRef && store === undefined) {
    throw new Error('连接串配置了 cert:// 证书引用，但宿主未注入 OPC UA 凭证存储')
  }

  // rootFolder 解析优先级：显式本地绝对路径 > 临时目录。延迟求值 fallback，避免
  // 环境里没有 TMPDIR 时，即使已给出绝对路径仍报错。
  const explicitFolder = [keystoreRef, trustRef].find(
    (value) => value !== undefined && !isCertificateReference(value),
  )
  const rootFolder = explicitFolder ?? fallbackRoot()

  // 客户端私钥/证书（可选）：独立于信任列表加载，只配 keystore 时也生效。
  if (keystoreRef !== undefined && isCertificateReference(keystoreRef)) {
    await prepareOwnCertificate(rootFolder, keystoreRef, store!)
  }

  if (settings.trustAll) {
    // 显式测试开关：保留自动接受，客户端证书仍按上面写入 own/。
    return { rootFolder, automaticallyAccept: true }
  }
  if (trustRef === undefined) {
    // 未配置信任证书：沿用阶段 1 的兼容行为（自动接受），保证已验证的 PoC 配置不回归。
    return { rootFolder, automaticallyAccept: true }
  }
  if (!isCertificateReference(trustRef)) {
    // 兼容旧的本地目录配置：OPCUACertificateManager 会扫描该目录下 trusted/certs。
    return { rootFolder, automaticallyAccept: false }
  }

  const bytes = await store!.load(trustRef)
  if (bytes === undefined) throw new Error(`信任证书引用不存在：${trustRef}`)
  const text = new TextDecoder().decode(bytes)
  const certs = parsePemBlocks(text).filter((block) => block.label === 'CERTIFICATE')
  if (certs.length === 0) {
    throw new Error(`信任证书引用 ${trustRef} 里没有可解析的 PEM CERTIFICATE 块`)
  }

  const trustedDir = join(rootFolder, 'trusted', 'certs')
  await mkdir(trustedDir, { recursive: true })
  for (const cert of certs) {
    const file = join(trustedDir, `${randomUUID()}.pem`)
    await writeFile(file, pemOf(cert), 'utf8')
  }
  return { rootFolder, automaticallyAccept: false }
}

async function prepareOwnCertificate(rootFolder: string, reference: string, store: OpcUaCertificateStore): Promise<void> {
  const bytes = await store.load(reference)
  if (bytes === undefined) throw new Error(`客户端证书引用不存在：${reference}`)
  const blocks = parsePemBlocks(new TextDecoder().decode(bytes))
  if (blocks.length === 0) {
    throw new Error(`客户端证书引用 ${reference} 里没有可解析的 PEM 块（需要 CERTIFICATE 与 PRIVATE KEY）`)
  }
  const privateKey = blocks.find((block) => block.label.includes('PRIVATE KEY'))
  const certificate = blocks.find((block) => block.label === 'CERTIFICATE')
  if (privateKey === undefined || certificate === undefined) {
    throw new Error(`客户端证书引用 ${reference} 必须同时包含 CERTIFICATE 与 PRIVATE KEY 块`)
  }
  const privateDir = join(rootFolder, 'own', 'private')
  const certDir = join(rootFolder, 'own', 'certs')
  await mkdir(privateDir, { recursive: true })
  await mkdir(certDir, { recursive: true })
  await writeFile(join(privateDir, 'private_key.pem'), pemOf(privateKey), { encoding: 'utf8', mode: 0o600 })
  await writeFile(join(certDir, `${randomUUID()}.pem`), pemOf(certificate), 'utf8')
}
