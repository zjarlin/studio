// 图片：直接交给浏览器解码，SVG/位图统一处理。
import type { Viewer } from './contract.ts'

const viewer: Viewer = (container, file, helpers) => {
  const url = helpers.objectUrl()
  const element = document.createElement('img')
  element.src = url
  element.alt = file.name
  element.style.cssText = 'max-width:100%;max-height:100%;margin:auto;display:block;object-fit:contain'
  element.addEventListener('error', () => {
    helpers.fail(`无法解码图片「${file.name}」，可能是浏览器不支持的格式（如 HEIC/TIFF）`)
  })
  element.addEventListener('load', () => {
    helpers.report(`${element.naturalWidth} × ${element.naturalHeight}`)
  })
  container.replaceChildren(element)
  return () => helpers.revoke(url)
}

export default viewer
