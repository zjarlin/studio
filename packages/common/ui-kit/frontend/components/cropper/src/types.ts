/**
 * `cropperjs` 2.x 的封装类型。
 *
 * 1.x 的 `Cropper.Options` / `Cropper.Data` 在 2.x 里都不存在了：2.x 是 Web Components
 * （`<cropper-canvas>` / `<cropper-selection>` …），配置直接写成元素属性，裁剪结果由
 * `selection.$toCanvas()` 异步产出。本文件只暴露组件真正用到的子集 —— 不重抄 2.x 的
 * 1300 行 `*.d.ts`，也不用 `any` 兜底。
 */

/** 一次裁剪在图片坐标系里的矩形（像素）。 */
export interface CropInfo {
  x: number
  y: number
  width: number
  height: number
}

export interface CropendResult {
  imgBase64: string
  imgInfo: CropInfo
}

/**
 * `ready` 事件交出的实例。保留 1.x 时代的方法名，`CopperModal` 的工具栏按名字调用
 * （`reset` / `rotate` / `scaleX` / `scaleY` / `zoom`），换实现不动调用方。
 */
export interface Cropper {
  /** 复位缩放、旋转与位置。 */
  reset(): void
  /** 旋转指定角度（度）。 */
  rotate(angle: number): void
  /** 水平翻转（每次调用取反）。 */
  scaleX(): void
  /** 垂直翻转（每次调用取反）。 */
  scaleY(): void
  /** 缩放；正数放大、负数缩小（与 1.x 的 `zoom(±0.1)` 同语义）。 */
  zoom(scale: number): void
  /** 当前选中区域（图片坐标系）。 */
  getData(): CropInfo
  /** 把选中区域导出成 canvas（异步：2.x 要等图片解码完）。 */
  getCroppedCanvas(): Promise<HTMLCanvasElement>
}

/** 组件支持的初始化选项：只列 2.x 里有对应点的项。 */
export interface CropperOptions {
  /** 裁剪框宽高比；默认 1（头像）。 */
  aspectRatio?: number
  /** 允许拖动图片。 */
  movable?: boolean
  /** 允许缩放。 */
  zoomable?: boolean
  /** 允许旋转。 */
  rotatable?: boolean
  /** 允许缩放（含滚轮 / 手势，2.x 合并成一个开关）。 */
  scalable?: boolean
  /** 裁剪框可拖动改变大小。 */
  resizable?: boolean
  /** 画布棋盘格背景。 */
  background?: boolean
  /** 选中框初始覆盖率（0–1）。 */
  initialCoverage?: number
}
