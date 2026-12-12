import { describe, expect, test } from 'bun:test'
import { ApiController, type HttpPlugin } from '@zjarlin/platform-http/backend'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend, installServiceResolver } from '@zjarlin/cordis-ext/backend'
import { FileStorageService } from '@zjarlin/system-file-ui/backend'
import { GRM_DB, type DbSession } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, principal } from '@zjarlin/platform-http-contract/shared'
import {
  CERT_KEY_PREFIX,
  CERT_REFERENCE_PREFIX,
  MISSING_SECRET_MESSAGE,
  OPCUA_CREDENTIAL_SECRET,
  OpcUaCredentialService,
  SecretTextCipher,
  STORED_KEY,
  undecryptableMessage,
} from '../index.ts'
// `__keyWrapForTest` 刻意**不**从 `../index.ts` 出：那是生产入口，把测试钩子挂在
// 它上面等于把「RFC 3394 的内部函数」变成对外 API。用例直接点文件名取。
import { __keyWrapForTest } from '../service/secret-text-cipher.ts'
import {
  OpcUaCertificateController,
  receiveCertificate,
} from '../controller/opcua-certificate-controller.ts'
import type { MultipartPart } from '@zjarlin/platform-wire/backend'

/**
 * `POST /iot/opcua/certificates/upload` 的行为 + 加密格式 + 凭证存储。
 *
 * 三层放在一个文件里，因为它们共用同一套「证书字节」样本，而三层的失效方式互不相同：
 *
 * | 层 | 坏了会怎样 | 由哪条守 |
 * | --- | --- | --- |
 * | 路由注册 | 前端上传按钮 404 | 注册契约 |
 * | 参数校验 | 文案与 JVM 分叉（前端按文案做提示） | 逐格文案 |
 * | 加密/存储 | 上传成功、OPC UA 连接永远要求重传（**无日志**） | 往返 + 位移 |
 *
 * 全部断言都对着 Kotlin 源码的原文，而不是对着本实现的输出反向写。
 */

// ---------------------------------------------------------------- RFC 3394 向量

/**
 * RFC 3394 §4 的官方向量。
 *
 * 为什么必须钉官方向量而不是「自己加密再自己解密」：往返只能证明两个方向互为逆，
 * 一个**同样错**的实现（例如轮次写反、计数器写反）也能往返成功，而与 JVM
 * （Nimbus / 标准 AES-KW）产生完全不同的密文 —— 症状是「JVM 写的证书 TS 解不开」，
 * 且只在混跑时出现。这两条向量把「实现是否符合标准」变成可执行的判据。
 *
 * 注意：Bun 1.4.2 的 `node:crypto` 里**没有任何**含 `wrap` 的 cipher
 * （`getCiphers()` 共 28 项），所以 AES-KW 只能手写 —— 那正是要钉向量的原因。
 */
describe('RFC 3394 官方向量（Bun 缺 aes256-wrap，必须手写）', () => {
  test('§4.1：128 位 KEK + 128 位明文（单块）', () => {
    const kek = Buffer.from('000102030405060708090A0B0C0D0E0F', 'hex')
    const plaintext = Buffer.from('00112233445566778899AABBCCDDEEFF', 'hex')
    const wrapped = __keyWrapForTest.aesKeyWrap(kek, plaintext)
    expect(wrapped.toString('hex').toUpperCase()).toBe('1FA68B0A8112B447AEF34BD8FB5A7B829D3E862371D2CFE5')
    expect(__keyWrapForTest.aesKeyUnwrap(kek, wrapped).toString('hex').toUpperCase())
      .toBe(plaintext.toString('hex').toUpperCase())
  })

  test('§4.6：256 位 KEK + 256 位明文（A256KW，本实现实际用的那一条）', () => {
    const kek = Buffer.from('000102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F', 'hex')
    const plaintext = Buffer.from('00112233445566778899AABBCCDDEEFF000102030405060708090A0B0C0D0E0F', 'hex')
    const wrapped = __keyWrapForTest.aesKeyWrap(kek, plaintext)
    expect(wrapped.toString('hex').toUpperCase()).toBe(
      '28C9F404C4B810F4CBCCB35CFB87F8263F5786E2D80ED326CBC7F0E71A99F43BFB988B9B7A02DD21',
    )
    expect(__keyWrapForTest.aesKeyUnwrap(kek, wrapped).toString('hex').toUpperCase())
      .toBe(plaintext.toString('hex').toUpperCase())
  })

  test('解包装时 A 回不到初始值就拒绝（改一位密钥或密文都要抛）', () => {
    const kek = Buffer.from('000102030405060708090A0B0C0D0E0F', 'hex')
    const wrapped = __keyWrapForTest.aesKeyWrap(
      kek,
      Buffer.from('00112233445566778899AABBCCDDEEFF', 'hex'),
    )
    const tampered = Buffer.from(wrapped)
    tampered[12] = (tampered[12] as number) ^ 0x01
    expect(() => __keyWrapForTest.aesKeyUnwrap(kek, tampered)).toThrow('不支持的密文格式')
    const otherKek = Buffer.from('0F0E0D0C0B0A09080706050403020100', 'hex')
    expect(() => __keyWrapForTest.aesKeyUnwrap(otherKek, wrapped)).toThrow('不支持的密文格式')
  })
})

// ------------------------------------------------------------------ JWE 往返

/**
 * `SecretTextCipher` 与 Kotlin `SecretTextCipherTest` 逐条对齐的四条判据。
 *
 * Kotlin 侧的断言是：5 段、`alg`/`enc` 取值、篡改必失败、同一个口令能解开。
 * 这里额外钉「header 的 `p2s` 每次都不同」，因为固定盐会让同一份证书每次加密
 * 得到同一段密文 —— 那在对象存储里看不出问题，但等于把「哪两份证书相同」写在了
 * 键之外的地方。
 */
describe('SecretTextCipher：与 JVM 兼容的 JWE', () => {
  const cipher = new SecretTextCipher('jwt-secret-for-tests-0123456789abcdef')

  test('往返成功，且是 5 段紧凑序列化', () => {
    const encrypted = cipher.encrypt('sensitive-value')
    expect(encrypted.split('.')).toHaveLength(5)
    expect(cipher.decrypt(encrypted)).toBe('sensitive-value')
  })

  test('header 是 PBES2-HS512+A256KW / A256GCM，p2c 与 Kotlin 的 220000 一致', () => {
    const [protectedB64] = cipher.encrypt('x').split('.')
    const header = JSON.parse(Buffer.from(protectedB64 as string, 'base64url').toString('utf8')) as {
      alg: string
      enc: string
      p2s: string
      p2c: number
    }
    expect(header.alg).toBe('PBES2-HS512+A256KW')
    expect(header.enc).toBe('A256GCM')
    expect(header.p2c).toBe(220_000)
    // 16 字节随机盐（Kotlin `SALT_BYTES = 16`）。
    expect(Buffer.from(header.p2s, 'base64url')).toHaveLength(16)
  })

  test('每次加密的盐都不同（同一明文得到不同密文）', () => {
    expect(cipher.encrypt('same')).not.toBe(cipher.encrypt('same'))
  })

  test('篡改密文体 / tag / 段数都会被拒', () => {
    const segments = cipher.encrypt('sensitive-value').split('.')
    const tamperedBody = [...segments]
    tamperedBody[3] = Buffer.from(
      Buffer.from(segments[3] as string, 'base64url').map((byte, index) => (index === 0 ? byte ^ 0x01 : byte)),
    ).toString('base64url')
    expect(() => cipher.decrypt(tamperedBody.join('.'))).toThrow()

    const tamperedTag = [...segments]
    tamperedTag[4] = Buffer.from(
      Buffer.from(segments[4] as string, 'base64url').map((byte, index) => (index === 0 ? byte ^ 0x01 : byte)),
    ).toString('base64url')
    expect(() => cipher.decrypt(tamperedTag.join('.'))).toThrow()

    expect(() => cipher.decrypt('a.b.c')).toThrow('不支持的密文格式')
  })

  test('换成另一个口令解不开（这是「JWT_SECRET 必须一致」的可执行版本）', () => {
    const encrypted = cipher.encrypt('secret')
    expect(() => new SecretTextCipher('another-secret-value').decrypt(encrypted)).toThrow()
  })

  test('p2c 超过上限的密文按「不支持的密文格式」拒绝（防 PBKDF2 放大器）', () => {
    const [protectedB64, ...rest] = cipher.encrypt('x').split('.')
    const header = JSON.parse(Buffer.from(protectedB64 as string, 'base64url').toString('utf8')) as Record<string, unknown>
    const amplified = Buffer.from(JSON.stringify({ ...header, p2c: 50_000_000 }), 'utf8').toString('base64url')
    expect(() => cipher.decrypt([amplified, ...rest].join('.'))).toThrow('不支持的密文格式')
  })
})

// ------------------------------------------------------------------ 路由契约

const CERT_BYTES = new Uint8Array([0x30, 0x82, 0x01, 0x0a, 0x00, 0xff, 0x10, 0x89])

/** 一个内存对象存储（`FileStorageService` 的测试替身，只实现证书路径用到的方法）。 */
function memoryStorage(): FileStorageService & { readonly objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>()
  const storage = {
    objects,
    async put(_session: DbSession, key: string, bytes: Uint8Array): Promise<void> {
      // 复制一份：`put` 的生产语义是「存下来」，而调用方之后可能复用那块 buffer。
      objects.set(key, new Uint8Array(bytes))
    },
    async read(key: string): Promise<Uint8Array | null> {
      return objects.get(key) ?? null
    },
    async readRange(): Promise<Uint8Array | null> {
      throw new Error('证书路径不读区间')
    },
    async delete(): Promise<boolean> {
      throw new Error('证书路径不删除')
    },
  }
  return storage as unknown as FileStorageService & { readonly objects: Map<string, Uint8Array> }
}

/** 一个只提供 `transaction` 的 `Db`：证书写走在事务里，用例不必开真库。 */
function fakeDb(): { transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T> } {
  const session: DbSession = {
    async query() {
      throw new Error('证书路径不写元数据行')
    },
  }
  return {
    async transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T> {
      return await fn(session)
    },
  }
}

function credentialService(secret: string | undefined): {
  readonly service: OpcUaCredentialService
  readonly storage: ReturnType<typeof memoryStorage>
} {
  const storage = memoryStorage()
  const service = new OpcUaCredentialService(fakeDb() as never, storage)
  installServiceResolver({
    getAll<T>(token: unknown): T[] {
      return token === OPCUA_CREDENTIAL_SECRET && secret !== undefined ? ([secret] as T[]) : ([] as T[])
    },
  })
  return { service, storage }
}

const ROUTE_KEY = '/iot/opcua/certificates'

const specsOf = (app: HttpPlugin) => app.routes

describe('端点注册契约', () => {
  test('/upload 注册在 /iot/opcua/certificates 下，且声明了 rawBody', () => {
    // 两个 `@inject` 都不参与路由表构造，只被 handler 闭包捕获。
    const controller = new OpcUaCertificateController(null as never)
    expect(controller).toBeInstanceOf(ApiController)
    const specs = specsOf(controller.routeApp)
    const upload = specs.find((spec) => spec.method === 'POST' && spec.path === `${ROUTE_KEY}/upload`)
    expect(upload).toBeDefined()
    // 少了 rawBody：转发的请求没有 body，`parseMultipartFormData` 收到 0 字节，
    // 报的是「缺少名为 file 的证书文件」—— 看起来像客户端没传文件。
    expect(upload?.rawBody).toBe(true)
  })

  test('不匿名：上传私钥必须要求登录态', () => {
    const controller = new OpcUaCertificateController(null as never)
    const upload = specsOf(controller.routeApp).find((spec) => spec.path === `${ROUTE_KEY}/upload`)
    // 不能复用匿名的 `/infra/file/upload`（那条为登录页的上传控件开放）。
    expect(upload?.anonymous).toBeFalsy()
  })

  test('不声明 rawResponse：响应是 JSON 信封里的 {reference, fileName}', () => {
    const controller = new OpcUaCertificateController(null as never)
    const upload = specsOf(controller.routeApp).find((spec) => spec.path === `${ROUTE_KEY}/upload`)
    // 上传端点回的是 JSON，不是字节 —— 与 `/infra/file/upload` 同一条处置
    // （`rawBody` 与 `rawResponse` 是两个正交开关）。
    expect(upload?.rawResponse).toBeUndefined()
  })
})

// ------------------------------------------------------------------ 参数校验

/**
 * multipart 手工拼装。
 *
 * 不用 `FormData`：Bun 会改写 part 的 `Content-Type` 与 `filename` 编码，而这一层
 * 要验的正是「服务端看到的原文是什么」。与 `system-file/tests/route.test.ts`
 * 同一处置。
 */
function multipartOf(parts: readonly { readonly name: string; readonly fileName?: string; readonly body: Uint8Array }[]): {
  readonly body: Uint8Array
  readonly contentType: string
} {
  const boundary = '----wtopcua'
  const chunks: Uint8Array[] = []
  for (const part of parts) {
    const disposition = part.fileName === undefined
      ? `Content-Disposition: form-data; name="${part.name}"`
      : `Content-Disposition: form-data; name="${part.name}"; filename="${part.fileName}"`
    chunks.push(new TextEncoder().encode(`--${boundary}\r\n${disposition}\r\n\r\n`))
    chunks.push(part.body)
    // 每段之后只是**分隔符**（`--boundary`），结束标记（`--boundary--`）只能在最后
    // 一个段之后出现一次。写成「每段都收尾」会让解析器在第一段就返回，于是
    // 「两个 file part」那条用例静默变成「只有一个」。
    chunks.push(new TextEncoder().encode('\r\n'))
  }
  chunks.push(new TextEncoder().encode(`--${boundary}--\r\n`))
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` }
}

const AUTHENTICATED = { principal: principal({ userId: 1, tenantId: '2002' }) }

async function upload(
  controller: OpcUaCertificateController,
  input: { readonly kind?: string; readonly parts: readonly { readonly name: string; readonly fileName?: string; readonly body: Uint8Array }[] },
  context: Record<string, unknown> = AUTHENTICATED,
): Promise<unknown> {
  const query = input.kind === undefined ? '' : `?kind=${encodeURIComponent(input.kind)}`
  const form = multipartOf(input.parts)
  const path = `${ROUTE_KEY}/upload`
  const request = new Request(`http://route.test${path}${query}`, {
    method: 'POST',
    headers: { 'content-type': form.contentType },
    body: form.body,
  })
  return controller.routeApp.handle({
    request,
    path,
    query: new URLSearchParams(query),
    context: context as never,
  })
}

async function failureOf(run: Promise<unknown>): Promise<{ readonly kind: string; readonly status: number; readonly message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) throw new Error(`期待平台错误，实际是：${String(caught)}`)
  return { kind: caught.kind, status: caught.status, message: caught.message }
}

const CERT_PART = { name: 'file', fileName: 'client.p12', body: CERT_BYTES } as const

describe('入参校验：文案逐字对齐 Kotlin', () => {
  test('缺 kind → 不支持的证书类型，并提示两个可用值', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, { parts: [CERT_PART] }))).message)
      .toBe('不支持的 OPC UA 证书类型：；可用 keystore 或 trust')
  })

  test('kind 不认识 → 同一句，且把原值带出来', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, { kind: 'ca', parts: [CERT_PART] }))).message)
      .toBe('不支持的 OPC UA 证书类型：ca；可用 keystore 或 trust')
  })

  test('kind 大小写与首尾空白按 Kotlin 的 trim/lowercase 归一', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    await expect(upload(controller, {
      kind: '  Client-Keystore  ',
      parts: [CERT_PART],
    })).resolves.toMatchObject({ fileName: 'opcua-certificate.p12' })
  })

  test('trust 槽位只收 pem/crt/cer；给 .p12 报扩展名不符', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, {
      kind: 'trust',
      parts: [{ name: 'file', fileName: 'client.p12', body: CERT_BYTES }],
    }))).message).toBe('证书文件扩展名不支持：.p12；允许 .pem, .crt, .cer')
  })

  test('keystore 槽位只收 p12/pfx/jks/keystore', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', fileName: 'ca.pem', body: CERT_BYTES }],
    }))).message).toBe('证书文件扩展名不支持：.pem；允许 .p12, .pfx, .jks, .keystore')
  })

  test('扩展名大写按小写比对（.P12 能过）', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    await expect(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', fileName: 'client.P12', body: CERT_BYTES }],
    })).resolves.toMatchObject({ fileName: 'opcua-certificate.p12' })
  })

  test('空文件 → 证书文件内容为空', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', fileName: 'empty.p12', body: new Uint8Array(0) }],
    }))).message).toBe('证书文件内容为空')
  })

  test('超过 1 MiB → 证书文件超过 1024 KiB 上限', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    const oversized = new Uint8Array(1024 * 1024 + 1)
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', fileName: 'big.p12', body: oversized }],
    }))).message).toBe('证书文件超过 1024 KiB 上限')
  })

  test('恰好 1 MiB 可以通过（上限是闭区间）', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    const exact = new Uint8Array(1024 * 1024)
    await expect(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', fileName: 'exact.p12', body: exact }],
    })).resolves.toMatchObject({ reference: expect.stringMatching(/^cert:\/\/opcua-cert-/) as unknown as string })
  })

  test('缺 file part → 缺少名为 file 的证书文件', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'other', fileName: 'client.p12', body: CERT_BYTES }],
    }))).message).toBe('缺少名为 file 的证书文件')
  })

  test('单词段（无 filename）不算文件 part', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    // 只有 `name="file"` 没有 `filename`：Ktor 那边是 `FormItem`，不命中 `FileItem`。
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [{ name: 'file', body: new Uint8Array([1, 2, 3]) }],
    }))).message).toBe('缺少名为 file 的证书文件')
  })

  test('文件名里的目录部分先剥掉再取扩展名（并把路径挤出报错文案）', () => {
    // 走 `receiveCertificate()` 而不是完整请求：multipart 的 `filename` 参数按 RFC
    // 把 `\\x` 当转义（`unquote()`），所以 Windows 路径**在 HTTP 层就**已经被还原成
    // 无分隔符的一串 —— 那样测不到这一层。这里直接构造 part，验的是本函数的判据。
    const part = (fileName: string): MultipartPart => ({
      name: 'file',
      fileName,
      contentType: null,
      bytes: CERT_BYTES,
    })
    // 目录名里有点、且文件名**没有**扩展名：按整串取会把 `.certs\\client` 当扩展名，
    // 既报错又把客户端路径写进服务端文案。
    expect(() => receiveCertificate([part('C:\\my.certs\\client')], ['p12', 'pfx', 'jks', 'keystore']))
      .toThrow('证书文件扩展名不支持：.；允许 .p12, .pfx, .jks, .keystore')
    expect(() => receiveCertificate([part('/etc/a.b/cert')], ['pem', 'crt', 'cer']))
      .toThrow('证书文件扩展名不支持：.；允许 .pem, .crt, .cer')
    // 带目录的合法文件名照常通过。
    expect(receiveCertificate([part('C:\\my.certs\\client.P12')], ['p12']).suffix).toBe('p12')
    expect(receiveCertificate([part('/etc/certs/ca.pem')], ['pem']).suffix).toBe('pem')
  })

  test('两个 file part → 一次只能上传一个证书文件', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    expect((await failureOf(upload(controller, {
      kind: 'keystore',
      parts: [CERT_PART, { name: 'file', fileName: 'b.p12', body: CERT_BYTES }],
    }))).message).toBe('一次只能上传一个证书文件')
  })

  test('匿名（没有主体）→ 401，且根本没走到解析', async () => {
    const { service, storage } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    const failure = await failureOf(upload(controller, { kind: 'keystore', parts: [CERT_PART] }, {}))
    expect(failure.kind).toBe('authentication')
    expect(failure.status).toBe(401)
    expect(storage.objects.size).toBe(0)
  })

  test('非 multipart 的请求体 → 平台那句「请求必须使用 multipart/form-data」', async () => {
    const { service } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    const path = `${ROUTE_KEY}/upload`
    const request = new Request(`http://route.test${path}?kind=keystore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new TextEncoder().encode('{}'),
    })
    const caught = await controller.routeApp.handle({
      request,
      path,
      query: new URLSearchParams('kind=keystore'),
      context: AUTHENTICATED as never,
    }).catch((error: unknown) => error)
    expect((caught as { message?: string }).message).toBe('请求必须使用 multipart/form-data')
  })
})

// ------------------------------------------------------------------ 上传结果

describe('上传成功：引用形状与落库内容', () => {
  test('响应是 {reference, fileName}，reference 是 cert://opcua-cert-<uuid>', async () => {
    const { service, storage } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    const payload = await upload(controller, { kind: 'keystore', parts: [CERT_PART] }) as {
      reference: string
      fileName: string
    }
    expect(payload.fileName).toBe('opcua-certificate.p12')
    expect(payload.reference).toMatch(/^cert:\/\/opcua-cert-[0-9a-f-]{36}$/)
    // 对象键**不含斜杠**（PG / MinIO / 本地三种后端都能直接接受）。
    expect([...storage.objects.keys()]).toEqual([payload.reference.slice(CERT_REFERENCE_PREFIX.length)])
    expect(storage.objects.has(`opcua-cert-${payload.reference.split('opcua-cert-')[1] as string}`)).toBe(true)
  })

  test('落库的是**密文文本**，不是证书原文（对象内容里搜不到 base64 明文）', async () => {
    const { service, storage } = credentialService('secret-0123456789abcdef0123456789abcdef')
    const controller = new OpcUaCertificateController(service)
    await upload(controller, { kind: 'keystore', parts: [CERT_PART] })
    const stored = [...storage.objects.values()][0] as Uint8Array
    const text = new TextDecoder('utf-8').decode(stored)
    // JWE 紧凑序列化恒 5 段。
    expect(text.split('.')).toHaveLength(5)
    expect(text).not.toContain(Buffer.from(CERT_BYTES).toString('base64'))
  })
})

// ------------------------------------------------------------------ 凭证读写

describe('OpcUaCredentialService：save / load 往返', () => {
  const SECRET = 'secret-0123456789abcdef0123456789abcdef'

  test('save 后 load 拿到原始字节（PKCS12 的二进制不经过 UTF-8 往返）', async () => {
    const { service } = credentialService(SECRET)
    const reference = await service.save(CERT_BYTES)
    expect(reference.startsWith(CERT_REFERENCE_PREFIX)).toBe(true)
    expect(await service.load(reference.slice(CERT_REFERENCE_PREFIX.length))).toEqual(CERT_BYTES)
    expect(await service.loadReference(reference)).toEqual(CERT_BYTES)
  })

  test('含 0x00 / 0xff / 非法 UTF-8 序列的字节也能原样回来', async () => {
    const { service } = credentialService(SECRET)
    // 一段**故意**不是合法 UTF-8 的字节：base64 包装如果漏了，解回来会是一串 U+FFFD。
    const bytes = new Uint8Array([0x00, 0xff, 0xfe, 0x80, 0x81, 0xc0, 0x27, 0xed, 0xa0, 0x80])
    const reference = await service.save(bytes)
    expect(await service.loadReference(reference)).toEqual(bytes)
  })

  test('空内容直接拒绝（save 不接受 0 字节）', async () => {
    const { service } = credentialService(SECRET)
    await expect(service.save(new Uint8Array(0))).rejects.toThrow('证书内容为空')
  })

  test('每个 key 都是新的 UUID（同一份证书两次上传得到两个引用）', async () => {
    const { service, storage } = credentialService(SECRET)
    const first = await service.save(CERT_BYTES)
    const second = await service.save(CERT_BYTES)
    expect(first).not.toBe(second)
    expect(storage.objects.size).toBe(2)
  })

  test('不是本实现生成的 key → null（协议层据此回退读本地文件）', async () => {
    const { service } = credentialService(SECRET)
    // 升级前上传到本地目录的旧引用是纯文件名，协议层要能回退。
    expect(await service.load('legacy-client.p12')).toBeNull()
    expect(await service.load('')).toBeNull()
    // 首字符是 `.`：`opcua-cert-..` 一类的 key 必须被挡住。
    expect(await service.load('opcua-cert-..')).toBeNull()
    expect(STORED_KEY.test('opcua-cert-..')).toBe(false)
    expect(STORED_KEY.test('opcua-cert-a')).toBe(true)
  })

  test('对象存储里的**别的**对象不会被当成证书读（键前缀是协议的边界）', async () => {
    const { service, storage } = credentialService('secret-0123456789abcdef0123456789abcdef')
    // `platform_object_storage` 与 `/infra/file` 共用一张表：一个装配配置里手填
    // `cert://<某个附件路径>` 时，**必须**得到 null（协议层据此回退读本地文件），
    // 而不是去读别人的附件字节、再把「解不开」当成证书损坏报出来。
    storage.objects.set('2026/11/logo.png', new TextEncoder().encode('not-a-jwe'))
    expect(await service.load('2026/11/logo.png')).toBeNull()
    expect(await service.loadReference('cert://2026/11/logo.png')).toBeNull()
  })

  test('key 匹配但对象不存在 → null（不是抛）', async () => {
    const { service } = credentialService(SECRET)
    expect(await service.load(`${CERT_KEY_PREFIX}00000000-0000-4000-8000-000000000000`)).toBeNull()
  })

  test('非 cert:// 的引用按路径处理，loadReference 回 null', async () => {
    const { service } = credentialService(SECRET)
    expect(await service.loadReference('/etc/opcua/client.p12')).toBeNull()
    expect(await service.loadReference('opcua-cert-abc')).toBeNull()
  })

  test('换密钥后读旧证书抛「无法解密」，且文案指向 JWT_SECRET 一致性', async () => {
    const { service, storage } = credentialService(SECRET)
    const reference = await service.save(CERT_BYTES)
    const key = reference.slice(CERT_REFERENCE_PREFIX.length)
    // 同一个存储、另一个口令：模拟「某个实例的 JWT_SECRET 不一致」。
    const other = new OpcUaCredentialService(fakeDb() as never, storage)
    installServiceResolver({ getAll: <T>(token: unknown) => (token === OPCUA_CREDENTIAL_SECRET ? (['different-secret-value'] as T[]) : ([] as T[])) })
    await expect(other.load(key)).rejects.toThrow(undecryptableMessage(key))
  })

  test('缺密钥时抛那句指向环境变量的原文（不是平台的 500 通用文案）', async () => {
    const { service } = credentialService(undefined)
    await expect(service.save(CERT_BYTES)).rejects.toThrow(MISSING_SECRET_MESSAGE)
  })

  test('空白字符的密钥按缺失处理（Kotlin 的 trim().takeIf(isNotEmpty)）', async () => {
    const { service } = credentialService('   ')
    await expect(service.save(CERT_BYTES)).rejects.toThrow(MISSING_SECRET_MESSAGE)
  })
})

// ------------------------------------------------------------------ 装配

describe('装配：容器能构造出这个 Controller', () => {
  test('按类取得到它，routeKey 对得上（@inject 元数据齐全）', async () => {
    const storage = memoryStorage()
    const root = new Context()
    await root.plugin(InversifyBackend)
    root.di.bindInstance(FileStorageService, storage)
    root.di.bindInstance(OPCUA_CREDENTIAL_SECRET, 'secret-0123456789abcdef0123456789abcdef')
    // `OpcUaCredentialService` 的 `@inject(GRM_DB)` 只需要一个带 `transaction`
    // 的对象；真实的 `Db` 由宿主装配，这里用最小替身证明注入面完整。
    root.di.bindInstance(GRM_DB, fakeDb() as never)
    /**
     * `get(ApiController)` 取不到（那是多绑定）—— 但这里**不能**用
     * `getAll(ApiController)`。
     *
     * ## 为什么 `getAll` 在本组里是个陷阱
     *
     * `getAll` 会**实例化全部** Controller，而 `ApiController` 是全局 token：
     * 同一个进程里任何一个包被加载，它的 Controller 也在这批里。于是本组会替
     * **别人**的依赖负连带责任 —— 实测合并跑时红在这里：
     *
     * ```
     * system-contract-crud: 契约目录快照没有被绑定。宿主必须在装配期先跑
     *   loadContractCrudCatalog() 并 di.bindInstance(CONTRACT_CATALOG, …)
     *   at new ContractOperationController (contract-operation-controller.ts:89)
     *   at getAll (…ServiceResolutionManager.js)
     * ```
     *
     * 那条错误与 OPC UA 证书毫无关系，却让本组红。它守的本来是「本 Controller
     * 的 `@inject` 元数据齐全」，而那件事用 `get(OpcUaCertificateController)`
     * 就能问 —— 直接按类取，容器只构造这一个，别人的依赖不参与。
     *
     * 顺带也就保持了 `find()` 那种「只找自己」的姿态：原来的 `find` 已经避开了
     * 「数量必须等于 1」的假设，但没避开「别人的构造会失败」。
     */
    const controller = root.di.get(OpcUaCertificateController)
    expect(controller).toBeInstanceOf(OpcUaCertificateController)
    expect(controller.routeKey).toBe(ROUTE_KEY)
  })
})
