/**
 * 旧插件密文信封的**只读**解码器。
 *
 * 旧实现（`aio-plugin-agent-memory` → 宿主 `/cryptography/open`）用的是
 * `aio-platform/lib/plugin/runtime/src/cryptography/keyring.rs` 里的格式：
 *
 * ```
 * byte 0        版本号（只有 1）
 * byte 1        密钥版本长度 L
 * byte 2…2+L    密钥版本 ASCII（当前是 "primary"）
 * byte 2+L…+12  12 字节 nonce
 * 余下           AES-256-GCM 密文 || 16 字节 tag
 * AAD = JSON.stringify([pluginSourceId, tenantId, purpose])
 * ```
 *
 * 本仓的 `backend/cipher.ts` 是另一套格式（无密钥版本前缀，AAD 只有 purpose），
 * **两套密文不互通**。这个文件之所以存在，是因为迁移只能「解旧 → 用新密钥重封」，
 * 而旧格式没有第二种读法；它不属于运行期代码，只被 `tools/import-legacy` 使用。
 *
 * 密钥来自宿主 `component-storage/keyring.json`（32 字节 JSON 数组，0600）。
 * 这个文件故意**不**负责找密钥、不读环境变量：调用方给什么就用什么，方便用例。
 */
import { createDecipheriv } from 'node:crypto'

const VERSION = 1
const NONCE_LENGTH = 12
const TAG_LENGTH = 16
const MAX_KEY_ID = 64

export class LegacyEnvelopeError extends Error {}

/** AAD 是 serde 序列化的三元组：`["<plugin source>","<tenant>","<purpose>"]`。 */
export function legacyAad(pluginSourceId: string, tenantId: string, purpose: string): Buffer {
  return Buffer.from(JSON.stringify([pluginSourceId, tenantId, purpose]), 'utf8')
}

/**
 * 解一封旧信封。
 *
 * 每条判据都给**可定位的错误**：迁移要能说清「是版本不对、密钥版本没配、还是
 * 密文被截断」，而不是一句 `unable to authenticate data`。
 */
export function openLegacyEnvelope(
  envelope: Uint8Array,
  key: Uint8Array,
  aad: Uint8Array,
): Uint8Array {
  const bytes = Buffer.from(envelope)
  if (bytes.length < 2 + NONCE_LENGTH + TAG_LENGTH) {
    throw new LegacyEnvelopeError(`信封长度不足（${bytes.length} 字节）`)
  }
  if (bytes[0] !== VERSION) {
    throw new LegacyEnvelopeError(`未知信封版本 ${String(bytes[0])}：本工具只认 1`)
  }
  const keyLength = bytes[1]!
  if (keyLength < 1 || keyLength > MAX_KEY_ID) {
    throw new LegacyEnvelopeError(`密钥版本长度非法（${String(keyLength)}）`)
  }
  const offset = 2 + keyLength
  if (bytes.length < offset + NONCE_LENGTH + TAG_LENGTH) {
    throw new LegacyEnvelopeError('信封被截断：nonce/tag 不完整')
  }
  const keyId = bytes.subarray(2, offset).toString('utf8')
  if (keyId !== 'primary') {
    // 宿主只启用过 `primary`（`load_keyring` 里 `Keyring::new("primary", ...)`）。
    // 出现别的名字说明拿错了信封或换了世代，必须显式报出来而不是猜。
    throw new LegacyEnvelopeError(`不认识的密钥版本 "${keyId}"：宿主只配置过 primary`)
  }
  const nonce = bytes.subarray(offset, offset + NONCE_LENGTH)
  const rest = bytes.subarray(offset + NONCE_LENGTH)
  const tag = rest.subarray(rest.length - TAG_LENGTH)
  const body = rest.subarray(0, rest.length - TAG_LENGTH)
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key), nonce)
  decipher.setAAD(Buffer.from(aad))
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(body), decipher.final()])
  } catch {
    throw new LegacyEnvelopeError('密文校验失败：密钥、AAD（插件/租户/用途）或数据对不上')
  }
}

/** `keyring.json` 的读法（32 字节 JSON 数组）。 */
export function keyFromKeyring(text: string): Buffer {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new LegacyEnvelopeError('密钥文件不是合法 JSON')
  }
  if (!Array.isArray(parsed) || parsed.length !== 32 || parsed.some((item) => typeof item !== 'number')) {
    throw new LegacyEnvelopeError('密钥文件必须是 32 个 0-255 的整数')
  }
  const bytes = Buffer.from(parsed as number[])
  if (bytes.length !== 32) throw new LegacyEnvelopeError('密钥长度必须是 32 字节')
  return bytes
}
