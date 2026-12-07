/**
 * 原文与图片的封存。
 *
 * ## 为什么不是「调用宿主加密端口」
 *
 * 旧插件把 `seal/open` 交给宿主的 Unix socket（`crypto.seal(path, bytes)`），
 * 密钥由宿主版本化管理。本仓没有等价端口，也不想为一个功能包新增宿主能力，
 * 所以这里自带一份 AES-256-GCM。
 *
 * **密文不互通**：旧库里的 `BYTEA` 是宿主封的，搬过来解不开。包 README 写明了
 * 「原文需重新录入」，迁移里也不假装能兼容。
 *
 * ## 格式
 *
 * ```
 * byte 0      版本号（当前 0x01）
 * byte 1…12   12 字节随机 nonce（GCM 的推荐长度）
 * byte 13…    密文 || 16 字节认证标签（Node 的 GCM 把 tag 追加在密文尾部）
 * ```
 *
 * 把版本号放在最前面是为了**将来换算法不留旧数据读不出来**：读到未知版本时给出
 * 一条明确的错误，而不是「解密失败，可能是密钥错了」。
 *
 * ## 用途（purpose）绑定
 *
 * 每个密文都带一段用途串（`<space>/source/<id>`、`<space>/secret/<id>`），
 * 作为 AAD 参与认证。服务端不会把来源的密文当秘密密文解开 —— 即使有人把两行
 * 密文互换了位置，认证也会失败。这是旧插件 `seal(purpose, value)` 的同一语义。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'

const VERSION = 1
const IV_LENGTH = 12
const TAG_LENGTH = 16

/** 32 字节密钥。`NOTE_VAULT_KEY` 只在这里读一次，其余地方拿的是派生后的 `Buffer`。 */
export function vaultKeyOf(source: string | undefined): Buffer {
  const material = (source ?? '').trim()
  if (material === '') {
    throw new Error(
      '随心记未配置加密密钥：请设置环境变量 NOTE_VAULT_KEY（任意长度字符串，'
      + '服务端按 SHA-256 派生成 32 字节 AES-256 密钥）。'
      + '未配置时不会退回空密钥或明文落库。',
    )
  }
  return createHash('sha256').update(material, 'utf8').digest()
}

export class Vault {
  private constructor(private readonly key: Buffer) {}

  static of(material: string | undefined): Vault {
    return new Vault(vaultKeyOf(material))
  }

  /** 32 位十六进制记录标识（与「节点 ID 无效」的校验同形）。 */
  static id(): string {
    return randomUUID().replaceAll('-', '')
  }

  seal(purpose: string, value: Uint8Array): Uint8Array {
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(purpose, 'utf8'))
    const sealed = Buffer.concat([cipher.update(Buffer.from(value)), cipher.final()])
    return Buffer.concat([Buffer.from([VERSION]), iv, sealed, cipher.getAuthTag()])
  }

  open(purpose: string, value: Uint8Array): Uint8Array {
    const bytes = Buffer.from(value)
    if (bytes.length < 1 + IV_LENGTH + TAG_LENGTH) {
      throw new Error('密文长度不足，数据可能被截断')
    }
    const version = bytes[0]
    if (version !== VERSION) {
      throw new Error(`未知的密文版本 ${String(version)}：本版本只认 1`)
    }
    const iv = bytes.subarray(1, 1 + IV_LENGTH)
    const tag = bytes.subarray(bytes.length - TAG_LENGTH)
    const body = bytes.subarray(1 + IV_LENGTH, bytes.length - TAG_LENGTH)
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv)
    decipher.setAAD(Buffer.from(purpose, 'utf8'))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(body), decipher.final()])
  }

  sealText(purpose: string, text: string): Uint8Array {
    return this.seal(purpose, Buffer.from(text, 'utf8'))
  }

  openText(purpose: string, value: Uint8Array): string {
    // `open` 的返回类型是 `Uint8Array`（不绑定 Node 的 `Buffer`），
    // 所以显式用 `Buffer.from` 再按 UTF-8 解 —— 直接 `.toString('utf8')` 会被
    // `Uint8Array.toString()` 吃掉参数，得到 `"1,2,3"` 这种逗号串。
    return Buffer.from(this.open(purpose, value)).toString('utf8')
  }
}
