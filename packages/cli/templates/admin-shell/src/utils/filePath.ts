import { appConfig } from '@/config'

/** 去掉查询串与哈希，取对象存储路径的最后一段。 */
const stripQuery = (text: string): string => text.split(/[?#]/, 1)[0]

/**
 * 把 MinIO/对象存储地址格式化成可读的对象路径。
 *
 * 与 iot-platform 的实现保持同一语义：取 `/get/` 之后的相对路径；
 * 取不到时退回原始值，调用方据此决定是否展示。
 */
export const formatStorageObjectPath = (value?: string | null): string => {
  const source = value?.trim()
  if (!source) {
    return '-'
  }
  const clean = stripQuery(source)
  const index = clean.indexOf('/get/')
  const result = index >= 0 ? clean.slice(index + '/get/'.length) : clean
  try {
    return decodeURIComponent(result.replace(/^\/+/, ''))
  } catch {
    return result.replace(/^\/+/, '')
  }
}

/** 把文件内容 API 的相对路径解析为当前宿主可访问地址。 */
export const resolveApiFileUrl = (value?: string | null): string => {
  const source = value?.trim()
  if (!source || /^(blob:|data:)/i.test(source)) {
    return source || ''
  }
  if (!/^https?:\/\//i.test(source) && !source.startsWith('/')) {
    return source
  }
  const base = appConfig.apiBase.replace(/\/+$/, '')
  const path = source.startsWith('/') ? source : new URL(source, 'http://localhost').pathname
  return path.startsWith(base) ? path : `${base}${path}`
}
