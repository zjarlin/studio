// 导入图标：把 PNG / JPEG / SVG 文件转成图元部件可用的内嵌 data URL。
// 导入按钮与编辑器里「更换图片」共用这一份清洗规则：脚本、事件属性、外链资源一律剥掉，
// 留下能通过图元校验的 data:image/... 字符串。
export const IMAGE_FILE_MAX_BYTES = 1024 * 1024

/** SVG 文件清洗：只保留被校验放行的图片 data URL，而不是原始文本。 */
function sanitizeSvg(source) {
  const document = new DOMParser().parseFromString(source, 'image/svg+xml')
  if (document.querySelector('parsererror')) throw new Error('SVG 文件格式无效')
  document
    .querySelectorAll('script,foreignObject,iframe,object,embed')
    .forEach((node) => node.remove())
  for (const element of Array.from(document.querySelectorAll('*'))) {
    for (const attribute of Array.from(element.attributes)) {
      const value = attribute.value.trim()
      if (
        /^on/i.test(attribute.name) ||
        ((attribute.name === 'href' || attribute.name.endsWith(':href')) &&
          !value.startsWith('#') &&
          !value.startsWith('data:'))
      ) {
        element.removeAttribute(attribute.name)
      }
    }
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(document.documentElement))}`
}

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
}

/** 文件 → 图片部件的 image 字段；类型或体积不合法时直接抛错，由调用方提示。 */
export async function imageFileSource(file) {
  if (!file) throw new Error('没有选择图标文件')
  if (file.size > IMAGE_FILE_MAX_BYTES) throw new Error('图标文件不能超过 1 MiB')
  const svg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
  if (!svg && !['image/png', 'image/jpeg'].includes(file.type)) {
    throw new Error('只支持 PNG、JPEG 或 SVG')
  }
  return svg ? sanitizeSvg(await file.text()) : readDataUrl(file)
}
