export {}

declare global {
  interface Window {
    /** 高德 JSAPI 2.0 在加载前读取的安全密钥。 */
    _AMapSecurityConfig: {
      securityJsCode: string
    }
  }
}
