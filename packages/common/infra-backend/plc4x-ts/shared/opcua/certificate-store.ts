/**
 * OPC UA 证书凭证契约（纯半边，浏览器可 import，不碰 node:* / node-opcua）。
 *
 * 对齐 Kotlin `OpcUaSecurity.kt` + `OpcUaCredentialStoreImpl.kt` 的产品语义：
 * 连接串里只放 `cert://<key>` 逻辑引用，证书内容不进连接串、不落明文文件，
 * 由宿主的共享凭证存储按 key 取回字节；多实例只要连同一个库即可共享证书。
 *
 * 本文件只定义引用语法与存取端口，不读文件、不做加解密——那些发生在宿主实现与
 * backend 会话连接阶段。离线校验（连接页保存前）也能用这里的纯函数。
 */

/** 证书逻辑引用前缀；与宿主凭证存储的 key 约定一致。 */
export const CERT_REFERENCE_PREFIX = 'cert://'

/** 引用名：纯文件名，不允许路径分隔符与 `..`，杜绝路径穿越。 */
const CERT_REFERENCE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** 判断一个字符串是否是合法证书引用；不合法返回 false，不抛错。 */
export function isCertificateReference(value: string): boolean {
  if (!value.startsWith(CERT_REFERENCE_PREFIX)) return false
  const name = value.slice(CERT_REFERENCE_PREFIX.length)
  return CERT_REFERENCE_NAME.test(name) && !name.includes('..')
}

/**
 * 校验并拆出引用的 key；不合法直接抛错。
 * 用于连接串解析与凭证读取前的硬门禁，避免把可疑字符串交给存储层。
 */
export function certificateKeyOf(value: string): string {
  if (!isCertificateReference(value)) {
    throw new Error(
      `OPC UA 证书引用不合法：${value}；应为 ${CERT_REFERENCE_PREFIX}<文件名>（纯文件名，不含路径分隔符）`,
    )
  }
  return value.slice(CERT_REFERENCE_PREFIX.length)
}

/**
 * 凭证存取端口：由宿主实现（AES-GCM 加密后入库），协议包与上传端点共享同一端口。
 *
 * `save` 返回可直接写进连接串的 `cert://<key>`；`load` 按引用取回原始证书字节，
 * 找不到返回 undefined，由调用方决定是报错还是回退（不在这里吞异常）。
 */
export interface OpcUaCertificateStore {
  save(content: Uint8Array): Promise<string>
  load(reference: string): Promise<Uint8Array | undefined>
}
