// `qrcode` 运行时包没有随包类型。这里声明本控件使用的窄接口，避免把
// DefinitelyTyped 的整包声明塞进组件的独立 program。
declare module 'qrcode' {
  export interface QRCodeRenderersOptions {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    scale?: number
    width?: number
    margin?: number
    color?: {
      dark?: string
      light?: string
    }
  }

  interface QRCodeApi {
    toCanvas(
      canvas: HTMLCanvasElement,
      text: string,
      options?: QRCodeRenderersOptions
    ): Promise<HTMLCanvasElement>
    toDataURL(text: string, options?: QRCodeRenderersOptions): Promise<string>
  }

  const QRCode: QRCodeApi
  export default QRCode
}
