import { appConfig } from '@ui-kit/host'
import { isInsecureAssetUrl } from './insecure-asset'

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
