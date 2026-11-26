/**
 * 与 Kotlin `SecretTextCipher`（`lib/common/crypto/crypto-core`）**逐字节兼容**的
 * 口令加密器：JWE 紧凑序列化，`PBES2-HS512+A256KW` 包 CEK、`A256GCM` 加密体。
 *
 * ## 为什么必须兼容，而不是「TS 侧自己定个格式」
 *
 * 同一份 `JWT_SECRET` 加密出来的密文，会在**两种部署之间共享**：迁移期 JVM 与 TS
 * 并行跑、以及「JVM 写入的证书被 TS 读出来」（反向同理）。格式一变，老证书全部
 * 解不开 —— 而症状是「OPC UA 连接突然要求重新上传证书」，没有任何一条日志指向
 * 加密格式。`SecretTextCipherTest` 的断言（5 段、`alg`/`enc` 取值、篡改必失败）
 * 在 TS 侧逐条复刻。
 *
 * ## Bun 上有个必须自己实现的环节：AES-KW
 *
 * `PBES2-HS512+A256KW` 的 KEK 包装是 RFC 3394 AES Key Wrap。Node 提供
 * `id-aes256-wrap` / `aes256-wrap`，**Bun 1.4.2 的 `node:crypto` 一个都没有**
 * （`getCiphers()` 共 28 项，零个含 `wrap`）。所以这里用 `aes-256-ecb` 手写
 * RFC 3394 —— 它是 6n 轮单块 ECB，实现本身不长，且能用官方测试向量核对
 * （用例里钉了 128/A256KW 两条向量，见 `tests/opcua-certificate.test.ts`）。
 *
 * ## 参数取值
 *
 * | 项 | 值 | 出处 |
 * | --- | --- | --- |
 * | alg | `PBES2-HS512+A256KW` | Kotlin `JWE_ALGORITHM` |
 * | enc | `A256GCM` | Kotlin `ENCRYPTION_METHOD` |
 * | p2s | 16 随机字节（base64url） | Kotlin `SALT_BYTES = 16` |
 * | p2c | 220000 | Kotlin `KDF_ITERATIONS` |
 * | PBKDF2 | HMAC-SHA512，`secret` 作口令，输入 `alg ‖ 0x00 ‖ p2s`，输出 32 字节 | RFC 7518 §4.8.1.1 |
 * | GCM IV | 12 随机字节 | JWE 惯例（Nimbus 同） |
 * | GCM AAD | protected header 的 ASCII 字节 | RFC 7516 §5.1 |
 */
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'

const ALGORITHM = 'PBES2-HS512+A256KW'
const ENCRYPTION_METHOD = 'A256GCM'
const SALT_BYTES = 16
const KDF_ITERATIONS = 220_000
const IV_BYTES = 12
const KEY_BYTES = 32

/** RFC 3394 §2.2.3.1 的默认初始值 A6A6A6A6A6A6A6A6。 */
const KEY_WRAP_IV = Buffer.from('A6A6A6A6A6A6A6A6', 'hex')

export class SecretTextCipher {
  private readonly secret: Buffer

  constructor(secret: string) {
    // Kotlin 侧 `PasswordBasedEncrypter(secret, …)` 直接用字符串口令，没有长度下限；
    // 这里也不加下限 —— 加了会让「JVM 上能跑、TS 上启动就抛」，而弱口令是部署
    // 配置问题（`JWT_SECRET` 在宿主 config 里已有 `min(32)` 的门禁）。
    this.secret = Buffer.from(secret, 'utf8')
  }

  encrypt(value: string): string {
    const p2s = randomBytes(SALT_BYTES)
    const header = {
      alg: ALGORITHM,
      enc: ENCRYPTION_METHOD,
      p2s: p2s.toString('base64url'),
      p2c: KDF_ITERATIONS,
    }
    // `JSON.stringify` 的键顺序就是 Nimbus 序列化的顺序（alg / enc / p2s / p2c）；
    // 顺序不影响正确性（AAD 是这段字节本身），但保持同样可以让密文在两侧看起来一致。
    const protectedB64 = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url')
    const cek = randomBytes(KEY_BYTES)
    const wrapped = aesKeyWrap(keyOf(this.secret, p2s, KDF_ITERATIONS), cek)
    const iv = randomBytes(IV_BYTES)
    const gcm = createCipheriv('aes-256-gcm', cek, iv)
    gcm.setAAD(Buffer.from(protectedB64, 'ascii'))
    const ciphertext = Buffer.concat([gcm.update(Buffer.from(value, 'utf8')), gcm.final()])
    return [
      protectedB64,
      wrapped.toString('base64url'),
      iv.toString('base64url'),
      ciphertext.toString('base64url'),
      gcm.getAuthTag().toString('base64url'),
    ].join('.')
  }

  decrypt(value: string): string {
    const segments = value.split('.')
    // 紧凑序列化恒 5 段。少于 5 段时 `headerOf` 会抛自己的话，多于 5 段说明
    // 这根本不是 JWE —— 提前判掉比让 GCM 报「tag 长度不对」好排查。
    if (segments.length !== 5) throw new Error('不支持的密文格式')
    const [protectedB64, wrappedB64, ivB64, ciphertextB64, tagB64] = segments as [string, string, string, string, string]
    const header = headerOf(protectedB64)
    // 与 Kotlin 同一条判据：算法或加密方法不是这一组，一律按「不支持的密文格式」拒绝，
    // 不去尝试降级（降级尝试会让 `alg: none` 之类的伪造密文有机会被接受）。
    if (header.alg !== ALGORITHM || header.enc !== ENCRYPTION_METHOD) {
      throw new Error('不支持的密文格式')
    }
    const cek = aesKeyUnwrap(keyOf(this.secret, Buffer.from(header.p2s, 'base64url'), header.p2c),
      Buffer.from(wrappedB64, 'base64url'))
    const gcm = createDecipheriv('aes-256-gcm', cek, Buffer.from(ivB64, 'base64url'))
    gcm.setAAD(Buffer.from(protectedB64, 'ascii'))
    gcm.setAuthTag(Buffer.from(tagB64, 'base64url'))
    return Buffer.concat([gcm.update(Buffer.from(ciphertextB64, 'base64url')), gcm.final()]).toString('utf8')
  }
}

interface JweHeader {
  readonly alg: string
  readonly enc: string
  readonly p2s: string
  readonly p2c: number
}

function headerOf(protectedB64: string): JweHeader {
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(protectedB64, 'base64url').toString('utf8'))
  } catch {
    throw new Error('不支持的密文格式')
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('不支持的密文格式')
  const header = parsed as Record<string, unknown>
  if (typeof header.alg !== 'string' || typeof header.enc !== 'string') {
    throw new Error('不支持的密文格式')
  }
  if (typeof header.p2s !== 'string' || typeof header.p2c !== 'number') {
    throw new Error('不支持的密文格式')
  }
  // `p2c` 是攻击者可控的输入。上限不是洁癖：一个 `p2c: 10^9` 的密文会让 PBKDF2
  // 在这里空转几分钟，等于给上传端点开了一个放大器。上限取 RFC 7518 §4.8.1.2
  // 的建议值（不低于该值即合规；这里取 1e6，远高于自己的 2.2e5）。
  if (!Number.isInteger(header.p2c) || header.p2c < 1 || header.p2c > 1_000_000) {
    throw new Error('不支持的密文格式')
  }
  return { alg: header.alg, enc: header.enc, p2s: header.p2s, p2c: header.p2c }
}

/** RFC 7518 §4.8.1.1：PBKDF2(HMAC-SHA512, secret, alg ‖ 0x00 ‖ p2s, p2c, 32)。 */
function keyOf(secret: Buffer, p2s: Buffer, iterations: number): Buffer {
  return pbkdf2Sync(secret, Buffer.concat([Buffer.from(ALGORITHM, 'ascii'), Buffer.from([0]), p2s]),
    iterations, KEY_BYTES, 'sha512')
}

// ------------------------------------------------------------------ RFC 3394 AES-KW

/**
 * RFC 3394 AES Key Wrap（n ≥ 2 个 8 字节块）。
 *
 * 用单块 ECB 拼出来（Bun 没有 `aes256-wrap`）。KEK 长度按 `ecbNameOf()` 分派：
 * 生产路径恒为 256 位（`A256KW`），但 128 位的官方向量（§4.1）要用 128 位 KEK 才能
 * 对上，而它验证的是「轮次 / 计数器 / 异或顺序」这套骨架本身。
 */
function aesKeyWrap(kek: Buffer, plaintext: Buffer): Buffer {
  const blocks = blockCount(plaintext.length)
  // 显式标注 `Buffer`（而不是让 TS 从 `Buffer.from()` 推出 `Buffer<ArrayBuffer>`）：
  // `xorCounter()` 每次都新建一个 `Buffer<ArrayBufferLike>`，不标注会在赋值处报
  // 「`ArrayBufferLike` 不能赋给 `ArrayBuffer`」—— 那两个类型在运行期是同一个东西，
  // 只是 `@types/node` 把 `SharedArrayBuffer` 也纳进了 `ArrayBufferLike`。
  let a: Buffer = Buffer.from(KEY_WRAP_IV)
  const r: Buffer[] = []
  for (let index = 0; index < blocks; index += 1) {
    r.push(Buffer.from(plaintext.subarray(index * 8, index * 8 + 8)))
  }
  for (let round = 0; round <= 5; round += 1) {
    for (let index = 1; index <= blocks; index += 1) {
      const b = ecbEncrypt(kek, Buffer.concat([a, r[index - 1] as Buffer]))
      a = xorCounter(b.subarray(0, 8), blocks * round + index)
      r[index - 1] = Buffer.from(b.subarray(8))
    }
  }
  return Buffer.concat([a, ...r])
}

function aesKeyUnwrap(kek: Buffer, wrapped: Buffer): Buffer {
  if (wrapped.length < 24 || wrapped.length % 8 !== 0) throw new Error('不支持的密文格式')
  const blocks = blockCount(wrapped.length - 8)
  let a: Buffer = Buffer.from(wrapped.subarray(0, 8))
  const r: Buffer[] = []
  for (let index = 0; index < blocks; index += 1) {
    r.push(Buffer.from(wrapped.subarray((index + 1) * 8, (index + 2) * 8)))
  }
  for (let round = 5; round >= 0; round -= 1) {
    for (let index = blocks; index >= 1; index -= 1) {
      const b = ecbDecrypt(kek, Buffer.concat([xorCounter(a, blocks * round + index), r[index - 1] as Buffer]))
      a = Buffer.from(b.subarray(0, 8))
      r[index - 1] = Buffer.from(b.subarray(8))
    }
  }
  // 完整性校验：解出来的 A 必须回到初始值，否则说明 KEK 不对或密文被改过。
  // 这条判据就是 RFC 3394 §2.2.2 的「A == IV 则接受」。
  if (!a.equals(KEY_WRAP_IV)) throw new Error('不支持的密文格式')
  return Buffer.concat(r)
}

function blockCount(length: number): number {
  if (length % 8 !== 0 || length < 16) throw new Error('不支持的密文格式')
  return length / 8
}

/** `A = A xor t`，`t` 按 64 位大端写进最后 8 字节。 */
function xorCounter(value: Buffer, counter: number): Buffer {
  const out = Buffer.from(value)
  let remaining = BigInt(counter)
  for (let index = 7; index >= 0; index -= 1) {
    out[index] = (out[index] as number) ^ Number(remaining & 0xffn)
    remaining >>= 8n
  }
  return out
}

/**
 * KEK 的长度 → ECB 算法名。
 *
 * RFC 3394 的 Key Wrap 对 KEK 长度是**泛型**的（128 / 192 / 256 都合法），所以这里
 * 按长度分派而不是写死 `aes-256-ecb`。生产路径上 KEK 恒为 256 位（`PBES2-HS512+A256KW`
 * 的 `A256KW` 就是 256），但 §4.1 的官方向量用的是 128 位 KEK —— 那一条能独立验证
 * 「轮次、计数器、异或顺序」写对了，而 §4.6 同时验证了本实现真正用的那组参数。
 * 只钉后者时，「刚好把小 KEK 的路径写错」不会被发现，而那正是将来接 `A128KW` 时会踩的坑。
 */
function ecbNameOf(key: Buffer): 'aes-128-ecb' | 'aes-192-ecb' | 'aes-256-ecb' {
  switch (key.length) {
    case 16:
      return 'aes-128-ecb'
    case 24:
      return 'aes-192-ecb'
    case 32:
      return 'aes-256-ecb'
    default:
      // KEK 长度不合法时给一句自己的话：`createCipheriv` 的 `Invalid key length`
      // 会被上层当成「密文格式错」之外的东西，掩盖真正的原因。
      throw new Error('不支持的密文格式')
  }
}

function ecbEncrypt(key: Buffer, block: Buffer): Buffer {
  const cipher = createCipheriv(ecbNameOf(key), key, null)
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(block), cipher.final()])
}

function ecbDecrypt(key: Buffer, block: Buffer): Buffer {
  const cipher = createDecipheriv(ecbNameOf(key), key, null)
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(block), cipher.final()])
}

/** 仅供用例核对 RFC 3394 官方测试向量；生产路径不导出。 */
export const __keyWrapForTest = { aesKeyWrap, aesKeyUnwrap }
