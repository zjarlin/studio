/**
 * 图片控件接受的 MIME 白名单。
 *
 * 只列浏览器能预览的位图/矢量图格式；`pjpeg` 是 IE 时代 JPEG 的历史别名，
 * 仍有个别安卓机相册返回它，所以保留。
 */
export type UploadImageFileType =
  | 'image/apng'
  | 'image/bmp'
  | 'image/gif'
  | 'image/jpeg'
  | 'image/pjpeg'
  | 'image/png'
  | 'image/svg+xml'
  | 'image/tiff'
  | 'image/webp'
  | 'image/x-icon'

/** 多图上传控件只对外暴露「整组链接」更新，不逐张通知。 */
export interface UploadImgsEmits {
  (e: 'update:modelValue', value: string[]): void
}
