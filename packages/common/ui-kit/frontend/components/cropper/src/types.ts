import type Cropper from 'cropperjs'

export interface CropendResult {
  imgBase64: string
  imgInfo: Cropper.Data
}

export type { Cropper }

/** `cropperjs` 的初始化选项；组件默认值覆盖了其中的常用项。 */
export type CropperOptions = Cropper.Options
