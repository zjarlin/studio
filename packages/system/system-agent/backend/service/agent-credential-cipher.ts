/**
 * Agent 服务商 API Key 的凭据加解密。
 *
 * ## 为什么不是新格式
 *
 * 迁移期 JVM 已经把用户保存的 Key 写成 JWE（PBES2-HS512+A256KW / A256GCM，
 * `JwtAgentCredentialCipher`）。TS 切换后如果换成另一套密文，旧行会直接读不出来，
 * 表现为「设置页显示已配置，生成时 401」。这里逐字实现同一套 JOSE 参数：
 *
 * - 口令 = `JWT_SECRET`（与登录签发同源，所有实例必须一致）；
 * - 密钥派生 = PBKDF2-HMAC-SHA512，salt = `alg || 0x00 || p2s`，迭代数取 header 的 `p2c`；
 * - 内容加密 = AES-256-GCM，AAD = base64url(header)；
 * - 兼容更早的 `v1.<iv>.<cipher+tag>` 格式（DIR / A256GCM，密钥 = SHA-256(context + secret)）。
 *
 * 逆过程必须与 Kotlin `SecretTextCipher` 互通，所以 header 里的 `p2s` / `p2c`
 * 由本实现写、由两端读；不要改成静态 salt 或固定 IV。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ENV, type Env } from '@zjarlin/config-center/backend/env'

const PBES2_ALGORITHM = 'PBES2-HS512+A256KW'
const CONTENT_ENCRYPTION = 'A256GCM'
const KDF_ITERATIONS = 220_000
const SALT_BYTES = 16
const AUTH_TAG_BYTES = 16
const LEGACY_FORMAT_VERSION = 'v1'
const LEGACY_KEY_CONTEXT = 'platform-agent-provider-credential'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

@Single()
export class AgentCredentialCipher {
  /** 首次真正加解密时才读 `JWT_SECRET`：只装包、不调用 `/agent/*` 的宿主
   *  不应因为这条可选能力而拒绝启动（契约夹具的 `listen:true` 用例就是这样）。 */
  private cachedSecret: string | undefined

  constructor(@inject(ENV) private readonly env: Env) {}

  private get secret(): string {
    return this.cachedSecret ??= this.env.get('JWT_SECRET')
  }

  /** 加密明文；输出 JWE compact serialization（5 段）。 */
  async encrypt(value: string): Promise<string> {
    const p2s = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
    const header = {
      p2s: base64Url(p2s),
      p2c: KDF_ITERATIONS,
      enc: CONTENT_ENCRYPTION,
      alg: PBES2_ALGORITHM,
    }
    const protectedHeader = base64Url(textEncoder.encode(JSON.stringify(header)))
    const kek = await deriveKey(this.secret, header.alg, p2s, header.p2c, ['wrapKey'])
    const cek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
    const encryptedKey = await crypto.subtle.wrapKey('raw', cek, kek, 'AES-KW')
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: source(iv), additionalData: source(textEncoder.encode(protectedHeader)), tagLength: 128 },
        cek,
        source(textEncoder.encode(value)),
      ),
    )
    const tagOffset = sealed.length - AUTH_TAG_BYTES
    return [
      protectedHeader,
      base64Url(new Uint8Array(encryptedKey)),
      base64Url(iv),
      base64Url(sealed.subarray(0, tagOffset)),
      base64Url(sealed.subarray(tagOffset)),
    ].join('.')
  }

  /**
   * 解密。当前格式与 JVM 的 `v1.` 旧格式都认；不认识的格式直接报错，
   * 不做「原样返回」兜底 —— 那会把密文当 Key 发给上游。
   */
  async decrypt(value: string): Promise<string> {
    if (value.startsWith(`${LEGACY_FORMAT_VERSION}.`)) {
      return this.decryptLegacy(value)
    }
    const segments = value.split('.')
    if (segments.length !== 5) throw new Error('不支持的凭据密文格式')
    const [protectedHeader, encryptedKey, iv, ciphertext, tag] = segments as [string, string, string, string, string]
    const header = parseHeader(protectedHeader)
    if (header.alg !== PBES2_ALGORITHM || header.enc !== CONTENT_ENCRYPTION) {
      throw new Error('不支持的凭据密文格式')
    }
    const kek = await deriveKey(this.secret, header.alg, decodeBase64Url(header.p2s), header.p2c, ['unwrapKey'])
    const cek = await crypto.subtle.unwrapKey(
      'raw',
      source(decodeBase64Url(encryptedKey)),
      kek,
      'AES-KW',
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    )
    const sealed = concat(decodeBase64Url(ciphertext), decodeBase64Url(tag))
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: source(decodeBase64Url(iv)), additionalData: source(textEncoder.encode(protectedHeader)), tagLength: 128 },
      cek,
      source(sealed),
    )
    return textDecoder.decode(plain)
  }

  /** 与 Kotlin `maskApiKey` 同口径：末四位，长度不足时只给四个圆点。 */
  mask(value: string): string {
    return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`
  }

  private async decryptLegacy(value: string): Promise<string> {
    const segments = value.split('.')
    if (segments.length !== 3 || segments[0] !== LEGACY_FORMAT_VERSION) {
      throw new Error('不支持的凭据密文格式')
    }
    const cipherAndTag = decodeBase64Url(segments[2]!)
    if (cipherAndTag.length < AUTH_TAG_BYTES) throw new Error('不支持的凭据密文格式')
    const keyBytes = await crypto.subtle.digest('SHA-256', source(textEncoder.encode(LEGACY_KEY_CONTEXT + this.secret)))
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: source(decodeBase64Url(segments[1]!)), additionalData: source(textEncoder.encode(LEGACY_KEY_CONTEXT)), tagLength: 128 },
      key,
      source(cipherAndTag),
    )
    return textDecoder.decode(plain)
  }
}

interface JweHeader {
  readonly p2s: string
  readonly p2c: number
  readonly enc: string
  readonly alg: string
}

function parseHeader(protectedHeader: string): JweHeader {
  const parsed = JSON.parse(textDecoder.decode(decodeBase64Url(protectedHeader))) as Partial<JweHeader>
  if (
    typeof parsed.p2s !== 'string' ||
    typeof parsed.p2c !== 'number' ||
    !Number.isInteger(parsed.p2c) ||
    parsed.p2c <= 0 ||
    typeof parsed.enc !== 'string' ||
    typeof parsed.alg !== 'string'
  ) {
    throw new Error('不支持的凭据密文格式')
  }
  return parsed as JweHeader
}

async function deriveKey(
  secret: string,
  algorithm: string,
  p2s: Uint8Array,
  iterations: number,
  usages: readonly KeyUsage[],
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', source(textEncoder.encode(secret)), 'PBKDF2', false, ['deriveKey'])
  const salt = concat(textEncoder.encode(algorithm), concat(new Uint8Array([0]), p2s))
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: source(salt), iterations, hash: 'SHA-512' },
    base,
    { name: 'AES-KW', length: 256 },
    false,
    usages as KeyUsage[],
  )
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const result = new Uint8Array(left.length + right.length)
  result.set(left)
  result.set(right, left.length)
  return result
}

function source(value: Uint8Array): BufferSource {
  return value as unknown as BufferSource
}

function base64Url(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url')
}

function decodeBase64Url(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, 'base64url'))
}
