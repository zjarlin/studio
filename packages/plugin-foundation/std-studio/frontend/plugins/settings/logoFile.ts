export const logoFileAccept = '.svg,.png,.jpg,.jpeg,.webp,.ico'

const maxLogoBytes = 1024 * 1024
const fileTypes: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
}
const allowedMimeTypes = new Set([...Object.values(fileTypes), 'image/vnd.microsoft.icon'])

export class LogoFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LogoFileError'
  }
}

const readDataUrl = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new LogoFileError('无法读取图标文件'))
    }
    reader.onerror = () => reject(new LogoFileError('无法读取图标文件'))
    reader.onabort = () => reject(new LogoFileError('无法读取图标文件'))
    reader.readAsDataURL(file)
  })

const validateImage = (dataUrl: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    let settled = false
    const finish = (error?: LogoFileError) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      image.onload = null
      image.onerror = null
      if (error) reject(error)
      else resolve()
    }
    const timer = window.setTimeout(() => finish(new LogoFileError('图标解码超时')), 15000)
    image.onerror = () => finish(new LogoFileError('图标无法解码，请更换图片'))
    image.onload = () => {
      const svg = dataUrl.startsWith('data:image/svg+xml')
      if (!svg && (!image.naturalWidth || !image.naturalHeight)) {
        finish(new LogoFileError('图标无法解码，请更换图片'))
        return
      }
      finish()
    }
    image.src = dataUrl
  })

/** 只接受 1 MB 内的常见位图/矢量图标，并先解码成功再保存。 */
export async function readLogoFile(file: File): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const mimeType = file.type.toLowerCase() || fileTypes[extension] || ''
  if (!fileTypes[extension] || !allowedMimeTypes.has(mimeType)) {
    throw new LogoFileError('仅支持 SVG、PNG、JPEG、WebP、ICO 图标')
  }
  if (file.size > maxLogoBytes) {
    throw new LogoFileError('图标大小不能超过 1 MB')
  }
  if (!file.size) {
    throw new LogoFileError('图标无法解码，请更换图片')
  }
  const dataUrl = await readDataUrl(file.slice(0, file.size, mimeType))
  await validateImage(dataUrl)
  return dataUrl
}
