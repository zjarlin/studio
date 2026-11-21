/** 二维码中心 logo 的形状与绘制参数（`logo` 传 string 时只用 `src`）。 */
export interface QrcodeLogo {
  src?: string
  logoSize?: number
  bgColor?: string
  borderSize?: number
  crossOrigin?: string
  borderRadius?: number
  logoRadius?: number
}
