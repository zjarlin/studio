/**
 * base64 data URL 转 Blob。
 *
 * 头像裁剪、图片上传都需要把 canvas 产物交回调用方；宿主与各页面包共用这一份，
 * 不再从应用壳的 `@/utils/filt` 取。
 */
export const dataURLtoBlob = (base64Buf: string): Blob => {
  const arr = base64Buf.split(',')
  const typeItem = arr[0]
  const mime = typeItem.match(/:(.*?);/)![1]
  const bstr = window.atob(arr[1])
  let n = bstr.length
  const u8arr = new Uint8Array(n)
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n)
  }
  return new Blob([u8arr], { type: mime })
}
