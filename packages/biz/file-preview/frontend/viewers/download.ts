// 兜底：不能内嵌预览的格式给出明确的下载入口。
import type { Viewer } from './contract.ts'

const viewer: Viewer = (container, file, helpers) => {
  const wrapper = document.createElement('div')
  wrapper.style.cssText = 'display:grid;place-items:center;gap:14px;padding:56px 24px;text-align:center'
  const title = document.createElement('p')
  title.textContent = `「${file.name}」暂不支持内嵌预览`
  title.style.cssText = 'margin:0;font-weight:650'
  const hint = document.createElement('p')
  hint.textContent = '可下载后使用本机应用打开。'
  hint.style.cssText = 'margin:0;opacity:.7;font-size:13px'
  const link = document.createElement('a')
  link.href = helpers.objectUrl()
  link.download = file.name
  link.textContent = '下载文件'
  link.className = 'preview-download'
  link.style.cssText =
    'display:inline-block;padding:8px 18px;border-radius:8px;background:#3b82f6;color:#fff;text-decoration:none'
  wrapper.append(title, hint, link)
  container.replaceChildren(wrapper)
  return () => helpers.revoke(link.href)
}

export default viewer
