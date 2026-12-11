/**
 * OPC UA 证书凭证的共享存储（Kotlin `OpcUaCredentialStoreImpl` 的同构翻译）。
 *
 * ## 为什么证书要进对象存储，而不是落盘
 *
 * 连接串里只写 `cert://<key>`：既没有绝对路径，也没有证书内容。于是同一份装配配置
 * 在任意实例上都能用 —— 多实例部署只要连同一个数据库（`platform_object_storage`
 * 就在业务库里），不需要证书目录、挂载卷或共享文件系统。这也顺带解决了路径穿越与
 * 「上传覆盖已有证书」：key 是服务端生成的 UUID，与客户端文件名无关。
 *
 * ## 加密格式必须与 JVM 逐字节兼容（`SecretTextCipher`）
 *
 * 迁移期两种进程会并行跑：JVM 写的证书要被 TS 读出来，反向同理。所以这里不自己定
 * 格式，直接复用 `SecretTextCipher`（JWE 紧凑序列化，`PBES2-HS512+A256KW` +
 * `A256GCM`）。格式一变的症状是「OPC UA 连接突然要求重新上传证书」，没有任何一条
 * 日志指向加密格式，所以 `secret-text-cipher.ts` 里连 header 的键顺序都保持一致。
 *
 * ## 密钥为什么**调用期**解析，而不是构造注入
 *
 * Kotlin 侧是 `by lazy { System.getenv("JWT_SECRET") … }`：不上传证书的环境不能因为
 * 缺密钥就启动失败。TS 侧对应的是 {@link OPCUA_CREDENTIAL_SECRET} 这个**宿主端口**
 * —— 它由宿主从运行期配置里绑进来（`JWT_SECRET`，与登录签发同源），而功能包不需要
 * 知道宿主配置长什么样。但它不能做构造注入：`InversifyBackend` 在每次
 * `bindInstance` 之后就把已满足依赖的 `@Single` 实例化并钉死成单例，绑晚一点就永久
 * 是 `undefined`（见 AGENTS.md 第 5 条与 `DEVICE_PREVIEW` 的实测）。所以走
 * `resolveService`，缺绑定时在**用**的那一刻抛一句指向部署的话。
 *
 * ## 为什么读侧对不认识的 key 回 `null` 而不是抛
 *
 * `load()` 的调用方是协议层：升级前上传到本地目录的旧引用还要能回退读文件，所以
 * 「这个 key 不是我生成的」必须是一个可分辨的**结果**（`null`），而不是异常。
 * 与 Kotlin `if (!STORED_KEY.matches(key)) return null` 同一判据。
 */
import { randomUUID } from 'node:crypto'
import { inject, getServiceOptional, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { FileStorageService } from '@zjarlin/system-file-ui/backend'
import type { OpcUaCertificateStore } from '@zjarlin/opcua-ts/shared'
import { SecretTextCipher } from './secret-text-cipher.ts'

/**
 * 证书加密口令的宿主端口。
 *
 * 值就是宿主的 `JWT_SECRET`（与登录签发同源，所有实例必须一致）。声明成本包自己的
 * token 而不是复用 `system-auth` 的 `AUTH_CONFIG`：后者是「令牌五项 + 回落租户」，
 * 为一个字符串把整个认证配置拖进 IoT 装配是过宽的耦合。
 *
 * 用 `Symbol.for`：同一进程里多次 import 必须得到同一个值（与 `GRM_DB` 同一理由）。
 */
export const OPCUA_CREDENTIAL_SECRET: ServiceToken<string> =
  Symbol.for('zjarlin.iot.opcua-credential-secret') as ServiceToken<string>

/** 连接串里的引用前缀；必须与 `protocol-opcua` 的 `OPCUA_CERT_REFERENCE_PREFIX` 一致。 */
export const CERT_REFERENCE_PREFIX = 'cert://'

/** 对象键前缀。 */
export const CERT_KEY_PREFIX = 'opcua-cert-'

/**
 * 读侧只认本实现生成的 key（Kotlin `STORED_KEY`）。
 *
 * 首字符不允许 `.`：否则 `opcua-cert-..` 这类 key 会让「纯文件名」这条保证出现缺口
 * （协议层的引用校验另有一道，这里的正则是不依赖它的第二道）。
 */
export const STORED_KEY = /^opcua-cert-[A-Za-z0-9][A-Za-z0-9._-]*$/

/** 缺密钥时的报错文案；逐字对齐 Kotlin，运维照这句话去查环境变量。 */
export const MISSING_SECRET_MESSAGE =
  'OPC UA 证书加密需要环境变量 JWT_SECRET（与平台登录签发同源，所有实例必须一致）'

/** 解密失败时的报错文案。 */
export function undecryptableMessage(key: string): string {
  return `OPC UA 证书 ${key} 无法解密：所有实例的 JWT_SECRET 必须一致，且不可在证书有效期内轮换`
}

@Single()
export class OpcUaCredentialService {
  /**
   * 一个进程内的密文器缓存。
   *
   * `SecretTextCipher` 只持有一个 `Buffer`（口令），构造成本可以忽略；缓存它的唯一
   * 目的是「每上传/读取一次证书就少解一次 token」—— 而 `resolveService` 每次都要问
   * 容器。**不缓存「密钥不存在」**：密钥缺席是部署状态，可能在进程生命周期内被补上
   * （配置中心热更新），把失败也缓存下来会让「补了配置还是报错」。
   */
  private cipher: { readonly secret: string; readonly value: SecretTextCipher } | undefined

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    // 对象存储是**可替换**的实现（Kotlin 侧有 local / minio / pg 三个，TS 侧目前只有
    // `PlatformFileStorageServiceImpl`）。注入点仍是抽象类：换实现是换一个 `@Single`，
    // 这里一行不动。
    @inject(FileStorageService) private readonly storage: FileStorageService,
  ) {}

  /**
   * 保存证书并返回可直接写入连接串的引用（`cert://opcua-cert-<uuid>`）。
   *
   * 顺序与 Kotlin 一致：先判空 → 生成 key → base64 → 加密 → 写对象存储。
   * base64 这一步不是冗余：`SecretTextCipher` 的入参是**文本**，把二进制证书直接
   * 当 UTF-8 传会静默损坏（PKCS12 里随机字节几乎必然构成非法序列，解回来的是
   * 一串 U+FFFD）。
   */
  async save(content: Uint8Array): Promise<string> {
    if (content.length === 0) throw new Error('证书内容为空')
    const key = CERT_KEY_PREFIX + randomUUID()
    const payload = new TextEncoder().encode(this.cipherOf().encrypt(base64Of(content)))
    // 走事务：`FileStorageService.put()` 的签名收 `DbSession` 而不是池上连接，
    // 因为「元数据行 + 对象字节」要落在同一条连接上（Kotlin 侧同样是
    // `transaction { … }`）。证书这里只有对象字节、没有元数据行，但它仍然必须是
    // 一次原子写 —— 半截写入的对象在上传响应里已经是「成功」，读回来却解不开。
    await this.db.transaction(async (session) => {
      await this.storage.put(session, key, payload)
    })
    return `${CERT_REFERENCE_PREFIX}${key}`
  }

  /**
   * 按 key 取回证书明文字节；不是本实现生成的 key、或对象不存在时回 `null`。
   *
   * `null` 与「解密失败」必须分开：前者是「协议层请回退读本地文件」（升级前的旧
   * 引用），后者是「这个 key 确实存在但所有实例的密钥不一致」—— 后者静默变成
   * `null` 会让 OPC UA 连接报「证书不存在」，排查方向完全错。
   */
  async load(key: string): Promise<Uint8Array | null> {
    if (!STORED_KEY.test(key)) return null
    // 先判 key 再看对象是否存在：顺序反了也不影响语义，但先判能省一次 SELECT ——
    // 而这条路径在采集侧是每次建连都会走的（协议层按引用取证书）。
    const stored = await this.storage.read(key)
    if (stored === null) return null
    const encoded = this.decryptOrThrow(key, new TextDecoder('utf-8').decode(stored))
    return bytesOfBase64(encoded, key)
  }

  /** `cert://<key>` → 证书字节；不是 `cert://` 引用时回 `null`（交给协议层按路径读）。 */
  async loadReference(reference: string): Promise<Uint8Array | null> {
    if (!reference.startsWith(CERT_REFERENCE_PREFIX)) return null
    return await this.load(reference.slice(CERT_REFERENCE_PREFIX.length))
  }

  private decryptOrThrow(key: string, payload: string): string {
    try {
      return this.cipherOf().decrypt(payload)
    } catch (error) {
      throw Object.assign(new Error(undecryptableMessage(key)), { cause: error })
    }
  }

  /**
   * 取（必要时造）密文器。
   *
   * 密钥同时参与「缓存是否还有效」的判定：配置中心把 `JWT_SECRET` 热更成另一个值时，
   * 拿旧口令加密的证书将再也解不开 —— 那是运维明确选择了轮换，不该被缓存悄悄掩盖。
   */
  private cipherOf(): SecretTextCipher {
    const secret = getServiceOptional(OPCUA_CREDENTIAL_SECRET)?.trim()
    if (secret === undefined || secret.length === 0) {
      throw new Error(MISSING_SECRET_MESSAGE)
    }
    if (this.cipher === undefined || this.cipher.secret !== secret) {
      this.cipher = { secret, value: new SecretTextCipher(secret) }
    }
    return this.cipher.value
  }
}

/** `Uint8Array` → 标准 base64（Kotlin `Base64.getEncoder()`，**不是** base64url）。 */
function base64Of(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
}

/**
 * 标准 base64 → 字节。
 *
 * 解不开时抛「无法解密」而不是「证书损坏」：这条路径上唯一的输入来自
 * {@link OpcUaCredentialService.save} 自己的 base64，它坏掉只可能有两种原因 ——
 * 密文被改（GCM tag 会先拦下）或密钥换了（`encrypt`/`decrypt` 用的是同一套）。
 * 所以文案统一指向密钥一致性，那是运维唯一能动的旋钮。
 */
function bytesOfBase64(encoded: string, key: string): Uint8Array {
  try {
    return new Uint8Array(Buffer.from(encoded, 'base64'))
  } catch (error) {
    throw Object.assign(new Error(undecryptableMessage(key)), { cause: error })
  }
}

/**
 * 把凭证服务适配成协议层的 `OpcUaCertificateStore`。
 *
 * 两边刻意不合并成一个类：`OpcUaCredentialService.load(key)` 收的是**裸 key**（给上传
 * 端点与内部回退用，`STORED_KEY` 正则只认 `opcua-cert-*`），而协议层契约的 `load` 收的是
 * **完整 `cert://` 引用**（见 `opcua-certificates.ts` 的 `store.load(trustRef)`）。直接把服务
 * 塞给 `createDeviceClientRuntime()`，协议层传进来的 `cert://…` 会被 `load` 的正则挡掉、
 * 静默返回 `null`，建连时表现为「信任证书引用不存在」。
 *
 * 适配器把契约的 `load(reference)` 转到服务的 `loadReference(reference)`（它负责剥前缀），
 * 并把服务的 `null`（非本实现生成的 key / 旧本地引用）转成契约要求的 `undefined` —— 让
 * 协议层据此回退读本地路径，正是升级兼容语义。`save` 语义两边一致，直接透传。
 */
export function asOpcUaCertificateStore(credentials: OpcUaCredentialService): OpcUaCertificateStore {
  return {
    save: (content) => credentials.save(content),
    load: async (reference) => (await credentials.loadReference(reference)) ?? undefined,
  }
}
