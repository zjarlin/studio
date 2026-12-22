export type SplatFormat = 'ply' | 'splat' | 'ksplat' | 'spz'

const FORMAT_BY_EXTENSION: Record<string, SplatFormat> = {
  ply: 'ply',
  splat: 'splat',
  ksplat: 'ksplat',
  spz: 'spz',
}

/** 只根据扩展名判断；.ply 也可能是普通网格，查看器会在解析失败时给出错误。 */
export function splatFormatOf(name: string): SplatFormat | undefined {
  const extension = name.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase() ?? ''
  return FORMAT_BY_EXTENSION[extension]
}

export function isSplatFileName(name: string): boolean {
  return splatFormatOf(name) !== undefined
}

export function isSplatAttachment(attachment: { name?: string } | null | undefined): boolean {
  return typeof attachment?.name === 'string' && isSplatFileName(attachment.name)
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}
