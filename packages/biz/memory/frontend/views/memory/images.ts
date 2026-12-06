/**
 * 随笔图片：浏览器侧读文件 → data URL，超限先压到 1600px JPEG。
 *
 * 为什么压缩在浏览器做：后端上限是「单张 ≤700 KB、合计 ≤700 KB、至多 4 张」，
 * 现代手机随手一张照片就 3 MB。前端不压，用户只能看到「图片太大」而不知道怎么办；
 * 旧插件（`web/attachments.js`）也是同一策略，文案逐字保留。
 *
 * 这里只做 IO 与尺寸处理，不碰 DI、不发请求 —— 图片最终作为 `AttachmentDraft`
 * 随 `capture()` 一起提交。
 */
import type { AttachmentDraft } from '@zjarlin/memory-ui/shared'

export const MAX_IMAGES = 4
export const MAX_IMAGE_BYTES = 700_000
const ACCEPTED = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
/** 压缩后的长边上限：再大只会把 700 KB 的预算浪费在像素上。 */
const MAX_EDGE = 1600

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('无法读取图片'))
    reader.readAsDataURL(file)
  })
}

function base64Bytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  return comma === -1 ? 0 : atob(dataUrl.slice(comma + 1)).length
}

/** 把一张超限图片缩到 `MAX_EDGE` 并转 JPEG（GIF 不能走这条路：会丢动画）。 */
async function shrink(file: File): Promise<{ dataUrl: string; contentType: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (context === null) {
    bitmap.close()
    throw new Error('无法处理图片')
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.82), contentType: 'image/jpeg' }
}

/**
 * 追加图片；校验不过就抛错并**不改动**已有列表（调用方保留原草稿）。
 *
 * 校验顺序与旧实现一致：先数量、再类型、再单张体积（GIF 明确拒绝自动压缩）、
 * 最后合计体积 —— 这样报错文案与用户当时的操作一一对应。
 */
export async function appendImages(
  existing: readonly AttachmentDraft[],
  files: readonly File[],
): Promise<AttachmentDraft[]> {
  if (files.length === 0) return [...existing]
  if (existing.length + files.length > MAX_IMAGES) throw new Error('最多添加 4 张图片')
  const images: AttachmentDraft[] = [...existing]
  for (const file of files) {
    if (!ACCEPTED.includes(file.type)) throw new Error('仅支持 PNG、JPEG、GIF 或 WebP')
    let dataUrl: string
    let contentType = file.type
    if (file.size <= MAX_IMAGE_BYTES) {
      dataUrl = await readAsDataUrl(file)
    } else {
      if (file.type === 'image/gif') throw new Error('GIF 不能自动压缩，请选择不超过 700 KB 的图片')
      const shrunk = await shrink(file)
      dataUrl = shrunk.dataUrl
      contentType = shrunk.contentType
    }
    const bytes = base64Bytes(dataUrl)
    if (bytes > MAX_IMAGE_BYTES) throw new Error('单张图片不能超过 700 KB')
    const total = images.reduce((sum, item) => sum + base64Bytes(item.dataUrl), 0)
    if (total + bytes > MAX_IMAGE_BYTES) throw new Error('图片总量不能超过 700 KB，请减少图片或先裁剪')
    images.push({ filename: file.name, contentType, dataUrl })
  }
  return images
}
