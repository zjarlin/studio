import { appConfig } from '@zjarlin/config-center/active'
import { isInsecureAssetUrl } from '@zjarlin/ui-foundation/style/insecure-asset'

/**
 * 文件地址解析：把对象存储键 / `/infra/file/content/{id}` 转成当前宿主可访问的地址。
 *
 * 领域归属是**文件**：这两个函数只回答「这条文件地址怎么落到本部署的 API 上」，
 * 与界面组件无关，所以住在 `system-file` 而不是 `ui-kit/utils`。
 *
 * 读 `@zjarlin/config-center/active` 的 `appConfig` 活绑定，而不是 ui-kit 的
 * `@zjarlin/ui-ports/host`：后者会让 system 包反向依赖 common 的端口工具（并且
 * `@zjarlin/ui-ports/host` 是按宿主装配的，文件包没有装配权）。`apiBase` 的发布方就是配置中心，
 * 直接读它的活绑定与读端口拿到的是同一个对象。
 */

/** 将文件内容 API 的相对路径解析为当前宿主可访问地址。 */
export const resolveApiFileUrl = (value?: string | null): string => {
  const source = value?.trim()
  if (!source || /^(blob:|data:)/i.test(source)) {
    return source || ''
  }
  if (isInsecureAssetUrl(source)) {
    return ''
  }
  let path: string
  try {
    path = new URL(source, 'http://localhost').pathname
  } catch {
    return source
  }
  const match = path.match(/\/(infra\/file\/content\/\d+)$/)
  if (!match) {
    return source
  }
  const suffixIndex = source.search(/[?#]/)
  const suffix = suffixIndex < 0 ? '' : source.substring(suffixIndex)
  const baseUrl = appConfig.apiBase.replace(/\/+$/, '')
  return `${baseUrl}/${match[1]}${suffix}`
}

/**
 * 「复制链接」用的**绝对地址**。
 *
 * ## 为什么要单独一个函数
 *
 * {@link resolveApiFileUrl} 的返回值是给 `<img src>` / `href` 用的**相对路径**
 * （`/admin-api/infra/file/content/{id}`）：页面内加载它没问题，因为浏览器会按当前
 * 文档的 origin 解析。但「复制链接」的语义是把地址交给**别处**——新标签页地址栏、
 * 企业微信、工单备注。那里没有「当前文档」，相对路径要么被当成搜索词，要么落到
 * 别的站点上，用户看到的就是「复制了，但打不开」。
 *
 * 所以复制前必须补上 origin。这里不读 `location` 的默认值而接受可选 `origin`，
 * 是为了让这条判据能在 node 里被单测（没有 window）。
 *
 * `apiBase` 本来就是绝对地址（跨域部署）时，`resolveApiFileUrl` 已经返回绝对地址，
 * 这里原样返回，不再二次拼接。
 */
export const absoluteApiFileUrl = (value?: string | null, origin?: string): string => {
  const resolved = resolveApiFileUrl(value)
  if (resolved === '') {
    return ''
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(resolved) || resolved.startsWith('//')) {
    return resolved
  }
  const base = origin ?? (typeof window === 'undefined' ? '' : window.location.origin)
  if (base === '') {
    return resolved
  }
  try {
    return new URL(resolved, base).href
  } catch {
    return resolved
  }
}

const decodePath = (path: string): string => {
  try {
    return decodeURIComponent(path) || '-'
  } catch {
    return path || '-'
  }
}

const extractObjectPath = (path: string): string => {
  const cleanPath = path.split(/[?#]/, 1)[0]
  const getIndex = cleanPath.indexOf('/get/')
  const result = getIndex >= 0 ? cleanPath.slice(getIndex + '/get/'.length) : cleanPath
  return decodePath(result.replace(/^\/+/, ''))
}

/** 把 MinIO/对象存储地址格式化成可读的对象路径。 */
export const formatStorageObjectPath = (value?: string | null): string => {
  const source = value?.trim()
  if (!source) {
    return '-'
  }
  try {
    return extractObjectPath(new URL(source).pathname)
  } catch {
    return extractObjectPath(source.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, ''))
  }
}
