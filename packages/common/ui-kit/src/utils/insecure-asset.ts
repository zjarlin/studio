/**
 * 判断地址是否为当前页面无法安全加载的明文 http 子资源。
 *
 * HTTPS 页面请求 http 图片时，浏览器会先把地址升级为 https 再请求；第三方主机若只提供
 * http 或证书无效（例如 test.yudao.iocoder.cn），就会以 ERR_CERT_AUTHORITY_INVALID 失败，
 * 并在控制台留下 Mixed Content 与证书告警。这里只拦截外部 http 绝对地址，
 * 相对路径、https 地址以及本地非安全上下文都不受影响。
 */
export const isInsecureAssetUrl = (value?: string | null, protocol?: string): boolean => {
  const source = value?.trim()
  if (!source || !/^http:\/\//i.test(source)) {
    return false
  }
  const currentProtocol =
    protocol ?? (typeof window === 'undefined' ? '' : window.location.protocol)
  return currentProtocol === 'https:'
}
