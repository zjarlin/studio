/**
 * 应用图标选择：格式/体积校验与解码。
 *
 * 应用壳与脚手架生成的宿主都需要同一套规则（只接受 1 MB 内的常见位图/矢量图标，
 * 且必须解码成功才替换界面图标），实现只保留这一份。错误信息通过 i18n key 返回，
 * 统一使用 `settings.*` 词条（`@zjarlin/i18n/messages` 的壳词条里只有这一套图标前缀）；
 * 需要另一套文案的调用方（登录页、个人中心）在 catch 里按 `LogoFileError.messageKey`
 * 映射自己的词条，不再靠模块级的「前缀 setter」改写全局状态。
 */
export const logoFileAccept = '.svg,.png,.jpg,.jpeg,.webp,.ico'

const maxLogoBytes = 1024 * 1024
const fileTypes: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon'
}
const allowedTypes = new Set([...Object.values(fileTypes), 'image/vnd.microsoft.icon'])

/** 词条前缀：词条表里唯一的图标前缀（`settings.*`，由 `@zjarlin/i18n` 提供）。 */
const messageKeyPrefix = 'settings'

export class LogoFileError extends Error {
  readonly messageKey: string

  constructor(messageKey: string) {
    super(messageKey)
    this.name = 'LogoFileError'
    this.messageKey = messageKey
  }
}

const fail = (suffix: string): LogoFileError => new LogoFileError(`${messageKeyPrefix}.${suffix}`)

const readDataUrl = (file: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(fail('logoReadFailed'))
        return
      }
      resolve(reader.result)
    }
    reader.onerror = () => reject(fail('logoReadFailed'))
    reader.onabort = () => reject(fail('logoReadFailed'))
    reader.readAsDataURL(file)
  })
}

const validateImage = (dataUrl: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const finish = (error?: LogoFileError) => {
      window.clearTimeout(timeout)
      image.onload = null
      image.onerror = null
      if (error) {
        reject(error)
        return
      }
      resolve()
    }
    const timeout = window.setTimeout(() => {
      finish(fail('logoDecodeFailed'))
    }, 15000)
    image.onerror = () => finish(fail('logoDecodeFailed'))
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) {
        finish(fail('logoDecodeFailed'))
        return
      }
      finish()
    }
    image.src = dataUrl
  })
}

/** 只接受 1 MB 内的常见位图/矢量图标，并先解码成功再替换界面图标。 */
export const readLogoFile = async (file: File): Promise<string> => {
  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const mimeType = file.type.toLowerCase() || fileTypes[extension]
  if (!fileTypes[extension] || !allowedTypes.has(mimeType)) {
    throw fail('logoUnsupported')
  }
  if (file.size > maxLogoBytes) {
    throw fail('logoTooLarge')
  }
  if (!file.size) {
    throw fail('logoDecodeFailed')
  }
  // 内嵌图片可随偏好保存；必须解码成功后，界面才替换当前图标。
  const imageFile = file.slice(0, file.size, mimeType)
  const dataUrl = await readDataUrl(imageFile)
  await validateImage(dataUrl)
  return dataUrl
}
