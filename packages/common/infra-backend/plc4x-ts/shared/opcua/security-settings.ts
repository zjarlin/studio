/**
 * OPC UA 连接串与安全参数解析（纯函数，浏览器可导入）。
 *
 * 连接串形如 `opc.tcp://host:4840/path?security-policy=Basic256Sha256&security-mode=Sign`。
 * 与 Kotlin `OpcUaSecurity.kt` 同口径的部分：
 * - policy / mode 按枚举名或完整 URI 精确匹配，写错直接报错，绝不退回 None；
 * - None 策略只能配 None 模式，签名/加密策略必须配 Sign / SignAndEncrypt；
 * - trust-all 与 trust-certificates 二选一。
 *
 * 与 Kotlin 的差异：Milo 要求显式 KeyStore，node-opcua 的 OPCUACertificateManager
 * 会自动生成客户端证书（PoC 门禁4 已验证），因此签名/加密策略**不强制** client-keystore；
 * 未配置信任证书时由 backend 沿用阶段 1 的自动接受行为（等效 trust-all，仅测试环境安全）。
 *
 * 阶段 2：`client-keystore` / `trust-certificates` 支持 `cert://<key>` 逻辑引用，
 * 引用语法在这里（纯半边、离线）就校验；字节的读取与写入 PKI 目录发生在 backend
 * 会话连接阶段。旧的本地绝对路径继续兼容。
 *
 * 本层只做字符串解析与组合校验，不读证书文件、不碰 node:*，离线环境也能校验。
 */
import { isCertificateReference } from './certificate-store.ts'

export type SecurityPolicyName =
  | 'None' | 'Basic128Rsa15' | 'Basic256' | 'Basic256Sha256'
  | 'Aes128_Sha256_RsaOaep' | 'Aes256_Sha256_RsaPss'

export type SecurityModeName = 'None' | 'Sign' | 'SignAndEncrypt'

/** node-opcua 的 SecurityPolicy URI 常量（与 OPC 基金会规定一致）。 */
export const POLICY_URIS: Readonly<Record<SecurityPolicyName, string>> = {
  None: 'http://opcfoundation.org/UA/SecurityPolicy#None',
  Basic128Rsa15: 'http://opcfoundation.org/UA/SecurityPolicy#Basic128Rsa15',
  Basic256: 'http://opcfoundation.org/UA/SecurityPolicy#Basic256',
  Basic256Sha256: 'http://opcfoundation.org/UA/SecurityPolicy#Basic256Sha256',
  Aes128_Sha256_RsaOaep: 'http://opcfoundation.org/UA/SecurityPolicy#Aes128_Sha256_RsaOaep',
  Aes256_Sha256_RsaPss: 'http://opcfoundation.org/UA/SecurityPolicy#Aes256_Sha256_RsaPss',
}

export interface OpcUaSecuritySettings {
  /** 规范化后的策略名。 */
  readonly policy: SecurityPolicyName
  /** 规范化后的模式名。 */
  readonly mode: SecurityModeName
  /** 去掉 query 后的端点 URL（opc.tcp://...）。 */
  readonly endpointUrl: string
  readonly username?: string
  readonly password?: string
  /** 客户端证书目录（node-opcua OPCUACertificateManager.rootFolder）；签名/加密时必填。 */
  readonly clientKeystore?: string
  /** 服务端证书目录；未配置且 trust-all=false 时由 OPCUACertificateManager 决定信任策略。 */
  readonly trustCertificates?: string
  readonly trustAll: boolean
  readonly timeoutMillis: number
}

const POLICY_NAMES = Object.keys(POLICY_URIS) as readonly SecurityPolicyName[]
const MODES: readonly SecurityModeName[] = ['None', 'Sign', 'SignAndEncrypt']

/** 把驼峰/连字符/完整 URI 归一到策略名；不认识就抛错。 */
function normalizePolicy(text: string): SecurityPolicyName {
  const found = POLICY_NAMES.find((name) =>
    name.toLowerCase() === text.toLowerCase() || POLICY_URIS[name].toLowerCase() === text.toLowerCase(),
  )
  if (found === undefined) {
    throw new Error(
      `不支持的 OPC UA 安全策略 ${text}；可用 ${POLICY_NAMES.join(' / ')}，或填完整策略 URI（# 须写成 %23）`,
    )
  }
  return found
}

function normalizeMode(text: string): SecurityModeName {
  const found = MODES.find((name) => name.toLowerCase() === text.toLowerCase())
  if (found === undefined) {
    throw new Error(`不支持的 OPC UA 安全模式 ${text}；可用 ${MODES.join(' / ')}`)
  }
  return found
}

/** 解析 opc.tcp 连接串；兼容 `opcua:tcp://` 前缀。 */
export function parseOpcUaConnection(
  connectionString: string,
  timeoutMillis: number,
): OpcUaSecuritySettings {
  const raw = connectionString.trim()
  if (raw === '') throw new Error('OPC UA 连接串为空')
  const normalized = raw.startsWith('opcua:tcp://') ? `opc.tcp://${raw.slice('opcua:tcp://'.length)}` : raw
  let url: URL
  try {
    url = new URL(normalized)
  } catch {
    throw new Error(`OPC UA 连接地址不合法：${raw}`)
  }
  if (url.protocol !== 'opc.tcp:') {
    throw new Error(`OPC UA 连接地址 scheme 必须是 opc.tcp：${raw}`)
  }
  if (url.hostname === '') throw new Error(`OPC UA 连接地址缺少主机：${raw}`)

  const param = (name: string): string | undefined => {
    const value = url.searchParams.get(name)?.trim()
    return value === undefined || value === '' ? undefined : value
  }
  // 与 Kotlin pick() 一致：驼峰与连字符都接受，连字符优先。
  const pick = (...names: string[]): string | undefined => names.map(param).find((v) => v !== undefined)

  const policy = normalizePolicy(pick('security-policy', 'securityPolicy') ?? 'None')
  const mode = normalizeMode(pick('security-mode', 'securityMode', 'message-security') ?? 'None')
  if ((policy === 'None') !== (mode === 'None')) {
    throw new Error(
      'OPC UA 安全策略与安全模式不匹配：None 策略只能配 None 模式，签名/加密策略必须配 Sign 或 SignAndEncrypt',
    )
  }

  const clientKeystore = pick('client-keystore')
  const trustCertificates = pick('trust-certificates')
  const trustAll = pick('trust-all')?.toLowerCase() === 'true'
  if (trustAll && trustCertificates !== undefined) {
    throw new Error('trust-all 与 trust-certificates 只能配置其一')
  }
  // cert:// 是逻辑引用，引用名必须是纯文件名（拒绝 .. 与路径分隔符）；本地绝对路径放行。
  for (const [name, value] of [['client-keystore', clientKeystore], ['trust-certificates', trustCertificates]] as const) {
    if (value !== undefined && value.startsWith('cert://') && !isCertificateReference(value)) {
      throw new Error(`${name} 的证书引用不合法：${value}；应为 cert://<文件名>（纯文件名，不含路径分隔符）`)
    }
  }
  // 签名/加密策略不强制 client-keystore：node-opcua 会自动生成客户端证书。
  // trustCertificates / trustAll 都不配时，backend 沿用阶段 1 的自动接受（见 opcua-certificates.ts）。

  // opc.tcp 非标准协议，URL.origin 恒为 "null"；直接按 scheme/authority/path 拼干净端点。
  const endpointUrl = `opc.tcp://${url.host}${url.pathname.replace(/\/$/, '')}`
  const username = pick('username')
  const password = pick('password')
  return {
    policy,
    mode,
    endpointUrl,
    ...(username === undefined ? {} : { username }),
    ...(password === undefined ? {} : { password }),
    ...(clientKeystore === undefined ? {} : { clientKeystore }),
    ...(trustCertificates === undefined ? {} : { trustCertificates }),
    trustAll,
    timeoutMillis: timeoutMillis > 0 ? timeoutMillis : 3_000,
  }
}
