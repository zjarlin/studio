import { appConfig } from '@zjarlin/config-center/active'
import { isInsecureAssetUrl } from '@zjarlin/ui-foundation/style/insecure-asset'

/**
 * 文件地址解析：把对象存储键 / `/infra/file/content/{id}` 转成当前宿主可访问的地址。
 *
 * 领域归属是**文件**：这两个函数只回答「这条文件地址怎么落到本部署的 API 上」，
 * 与界面组件无关，所以住在 `system-file` 而不是 `ui-kit/utils`。
 *
 * 读 `@zjarlin/config-center/active` 的 `appConfig` 活绑定，而不是 ui-kit 的
 * `@ui-kit/host`：后者会让 system 包反向依赖 common 的端口工具（并且
 * `@ui-kit/host` 是按宿主装配的，文件包没有装配权）。`apiBase` 的发布方就是配置中心，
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
