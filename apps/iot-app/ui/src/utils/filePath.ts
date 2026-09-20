import { config } from '@/config/axios/config'

/** 将文件内容 API 的相对路径解析为当前宿主可访问地址 */
export const resolveApiFileUrl = (value?: string | null) => {
  const source = value?.trim()
  if (!source || /^(blob:|data:)/i.test(source)) {
    return source || ''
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
  const baseUrl = config.base_url.replace(/\/+$/, '')
  return `${baseUrl}/${match[1]}${suffix}`
}

export const formatStorageObjectPath = (value?: string | null) => {
  const source = value?.trim()
  if (!source) {
    return '-'
  }

  const stripQuery = (text: string) => text.split(/[?#]/, 1)[0]
  const extractObjectPath = (path: string) => {
    const cleanPath = stripQuery(path)
    const getIndex = cleanPath.indexOf('/get/')
    const result = getIndex >= 0 ? cleanPath.slice(getIndex + '/get/'.length) : cleanPath
    return decodePath(result.replace(/^\/+/, ''))
  }
  const decodePath = (path: string) => {
    try {
      return decodeURIComponent(path) || '-'
    } catch {
      return path || '-'
    }
  }

  try {
    const url = new URL(source)
    return extractObjectPath(url.pathname)
  } catch {
    return extractObjectPath(source.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, ''))
  }
}
