/**
 * OPC UA 原生客户端证书上传端点（Kotlin `OpcUaCertificateController` 的同构翻译）。
 *
 * `POST /iot/opcua/certificates/upload?kind=keystore|trust`，`multipart/form-data` 里
 * 文件名必须是 `file`。证书经 {@link OpcUaCredentialService} 加密后写入平台共享对象
 * 存储，响应回 `cert://<key>` 引用 —— 连接串里既没有绝对路径也没有证书内容，多实例
 * 只要连同一个库/存储就能共享同一份配置。
 *
 * ## 刻意不 `anonymous`
 *
 * 这是**上传私钥**的端点，不能复用匿名的 `/infra/file/upload`（那条为登录页的上传
 * 控件开放，返回的是可访问 URL 而不是本地路径）。Kotlin 侧同样只要求登录态，
 * 细粒度权限留在菜单层，所以这里只有 `requirePrincipalOf` 这一道。
 *
 * ## 不提供列举 / 删除
 *
 * Kotlin 侧就没有：证书一旦能按列表取出，就等于把私钥变成可浏览的附件。上传时
 * 服务端生成的 key 与客户端文件名无关（UUID），于是「覆盖已有证书」也不可能发生。
 *
 * ## 为什么读 `rawBytes` 而不是 `request.formData()`
 *
 * 转发的 `Request` **没有 body**（正文挂在 `RAW_BYTES` 符号上，见
 * `platform-http` 的 `forwardedRequest`），且 `formData()` 会给 part 的
 * `Content-Type` 补 `;charset=utf-8` —— 证书是二进制，任何一处改写都会让 PKCS12
 * 解不开。所以走平台层共用的 `parseMultipartFormData()`，路由必须声明
 * `detail: { rawBody: true }`。
 *
 * ## 响应形状
 *
 * `{"reference":"cert://opcua-cert-<uuid>","fileName":"opcua-certificate.<原扩展名>"}`
 * 逐字对齐 Kotlin。`fileName` 只是给用户看的展示名（与落库的 key 无关），
 * 前端 `ConnectionOptions.vue` 只取 `reference`（`path` 是旧后端的兼容回退）。
 */
import { parseMultipartFormData, type MultipartPart } from '@zjarlin/platform-wire/backend'
import { ApiController, createRoutePlugin, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { OpcUaCredentialService } from '../service/opcua-credential-service.ts'

const ROUTE_KEY = '/iot/opcua/certificates'

/**
 * 证书上传端点的接口库分栏与标题。
 *
 * 分栏与协议接入面板同一栏（`protocol-ingestion` 的 `INGESTION_TAG`）：证书只在
 * 「配置 OPC UA 连接」时上传（`ConnectionOptions.vue` 的两个 `certificateKinds` 槽位），
 * 它是那块面板的一个动作，不是独立的资源域。单独开一栏会在接口库里多出一条只有
 * 一个端点的栏目 —— 分栏的判据是「少而稳定」，不是「一 Controller 一栏」。
 *
 * 两处字面量而不是跨文件 import 那个常量：分栏只是一个展示字符串，为它建立
 * controller 之间的模块依赖不值当（那会让求值顺序变成一个隐含约束）。
 *
 * 标题只写「上传 OPC UA 客户端证书」，不写「加密保存」——响应体里看得见的是
 * `cert://<uuid>` 引用与展示用文件名（见下面「响应形状」），把加密细节写进卡片标题
 * 只会挤掉真正需要一眼看到的那件事。
 *
 * 注意这条**只有 `rawBody`**（正文是 multipart 字节），**没有** `rawResponse`
 * （响应是普通 JSON 信封里的 `{reference, fileName}`）。两个开关正交，这里刻意只带一个。
 */
const OPCUA_TAG = '协议接入'

const UPLOAD_DETAIL: LegacyRouteDetail = { summary: '上传 OPC UA 客户端证书', tags: [OPCUA_TAG] }

/**
 * 证书文件很小，1 MiB 足够装下证书链；限制上限避免把上传端点当通用文件中转
 * （Kotlin `MAX_CERTIFICATE_BYTES`）。
 */
export const MAX_CERTIFICATE_BYTES = 1024 * 1024

/** `kind` 的两个槽位与各自的允许扩展名（Kotlin `OpcUaCertificateKind`）。 */
export const CERTIFICATE_KINDS: Readonly<Record<string, readonly string[]>> = {
  keystore: ['p12', 'pfx', 'jks', 'keystore'],
  trust: ['pem', 'crt', 'cer'],
}

/**
 * `kind` 的别名映射（Kotlin 的 `when` 两支）。
 *
 * 别名是历史：前端传的是 `keystore` / `trust`（`ConnectionOptions.vue` 的
 * `certificateKinds`），而 `client-keystore` / `trust-certificates` 是连接**参数名**，
 * 早期版本直接把它们当 `kind` 传。两者都接受，判定叠在同一个槽位上。
 */
const KIND_ALIASES: Readonly<Record<string, keyof typeof CERTIFICATE_KINDS>> = {
  keystore: 'keystore',
  'client-keystore': 'keystore',
  trust: 'trust',
  'trust-certificates': 'trust',
}

@Single(ApiController)
export class OpcUaCertificateController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(OpcUaCredentialService) private readonly credentials: OpcUaCredentialService) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(ROUTE_KEY, (app: AnyElysia) => { defineRuntimeRoutes(app)
  .post(
          '/upload',
          async ({ rawBytes, request }) => {
            const kind = new URL(request.url).searchParams.get('kind') ?? ''
            const suffixes = suffixesOf(kind)
            const certificate = receiveCertificate(partsOf(rawBytes, request), suffixes)
            const reference = await this.credentials.save(certificate.content)
            return { reference, fileName: `opcua-certificate.${certificate.suffix}` }
          },
          // `rawBody`：正文是 multipart 字节，必须原样转发（上面文件头有理由）。
          // **不**标 `anonymous`：上传私钥要求登录态。`detail` 与文档字段**展开合并**
          // 成同一个对象 —— 拆成两次传会覆盖掉 `rawBody`，症状是正文不被转发、
          // 服务端拿到空 multipart。
          { ...UPLOAD_DETAIL, rawBody: true },
        )
    return app })
  }
}

// ------------------------------------------------------------------ 入参校验

/** `kind` → 允许的扩展名；不认识的 `kind` 直接报 Kotlin 那句原文。 */
export function suffixesOf(kind: string): readonly string[] {
  const normalized = KIND_ALIASES[kind.trim().toLowerCase()]
  if (normalized === undefined) {
    throw platformError('validation', `不支持的 OPC UA 证书类型：${kind}；可用 keystore 或 trust`)
  }
  return CERTIFICATE_KINDS[normalized] as readonly string[]
}

/** 一次上传只认一个 `file` part；多给 / 不给都按 Kotlin 的文案拒绝。 */
export interface ReceivedCertificate {
  readonly content: Uint8Array
  /** 小写扩展名（不含点）。 */
  readonly suffix: string
}

/**
 * 从 multipart 里取出唯一那个 `file` part 并校验。
 *
 * 判据次序与 Kotlin 逐条一致，**不要**为了「更早报错」重排：
 *
 * 1. `Content-Type` 不是 multipart → `请求必须使用 multipart/form-data`（平台层给）；
 * 2. `kind` 不认识 → `不支持的 OPC UA 证书类型：…`（在解析之前，Kotlin 也是先
 *    `OpcUaCertificateKind.of(kind)`）；
 * 3. 两个 `file` part → `一次只能上传一个证书文件`；
 * 4. 一个都没有 → `缺少名为 file 的证书文件`；
 * 5. 扩展名 → 体积 → 空内容。
 *
 * 第 5 步的次序有讲究：一个 0 字节的 `.txt` 报的是**扩展名**不符（Kotlin 在流式
 * 读取之前就先判名字），把它换成「内容为空」会让「我传错文件类型了」这个真实原因
 * 藏起来。
 */
export function receiveCertificate(
  parts: readonly MultipartPart[],
  suffixes: readonly string[],
): ReceivedCertificate {
  let received: ReceivedCertificate | null = null
  for (const part of parts) {
    // 只认名为 `file` 的文件 part：别的名字直接跳过（Kotlin `part.name == "file"`），
    // 且**不计入**「一次只能上传一个」—— 那是 Kotlin 的判定顺序。
    if (part.fileName === null || part.name !== 'file') continue
    if (received !== null) throw platformError('validation', '一次只能上传一个证书文件')
    received = readCertificate(part, suffixes)
  }
  if (received === null) throw platformError('validation', '缺少名为 file 的证书文件')
  return received
}

/**
 * 单个 part 的扩展名 / 体积 / 空内容校验（Kotlin `readCertificate`）。
 *
 * 文件名先按 `/` 与 `\` 取末段再取扩展名：浏览器在部分平台会发 Windows 风格路径，
 * 而 `C:\certs\a.p12` 的「扩展名」如果按整串取会因为反斜杠前的点而误判。
 */
function readCertificate(part: MultipartPart, suffixes: readonly string[]): ReceivedCertificate {
  const rawName = (part.fileName ?? '').split('/').pop()?.split('\\').pop() ?? ''
  const dot = rawName.lastIndexOf('.')
  const suffix = (dot < 0 ? '' : rawName.slice(dot + 1)).toLowerCase()
  if (!suffixes.includes(suffix)) {
    throw platformError(
      'validation',
      `证书文件扩展名不支持：.${suffix}；允许 ${suffixes.map((item) => `.${item}`).join(', ')}`,
    )
  }
  if (part.bytes.byteLength > MAX_CERTIFICATE_BYTES) {
    throw platformError('validation', `证书文件超过 ${MAX_CERTIFICATE_BYTES / 1024} KiB 上限`)
  }
  if (part.bytes.byteLength === 0) throw platformError('validation', '证书文件内容为空')
  return { content: part.bytes, suffix }
}

/**
 * 拿原始字节并解析 multipart。
 *
 * `rawBytes === undefined` 只有一个来源：**忘了在路由上标 `rawBody`**。那时转发的
 * 请求没有 body，`formData()` 会抛 `Body already used` 之类的远端错误 —— 排查方向
 * 完全错（看起来像客户端发的体有问题）。所以这里显式报装配缺陷，与
 * `system-file/backend/route.ts` 的 `bytesOf()` 同一处置。
 */
function partsOf(rawBytes: Uint8Array | undefined, request: Request): readonly MultipartPart[] {
  if (rawBytes === undefined) {
    throw new Error(
      'iot-assembly: /iot/opcua/certificates/upload 没有声明 detail.rawBody，请求体没有被转发。'
      + '上传端点必须标 rawBody（见 backend/controller/opcua-certificate-controller.ts 文件头）。',
    )
  }
  return parseMultipartFormData(request.headers.get('content-type'), rawBytes)
}
