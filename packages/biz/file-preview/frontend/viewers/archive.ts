/**
 * 压缩包：只列目录，不解压。
 *
 * 为什么只支持 `zip` 家族：浏览器里可用的解析器（JSZip）只读 ZIP；`tar/gz/xz/7z/rar`
 * 需要各自的解码器，而其中 rar/7z 的公开实现带授权限制。与其「点开就报错」，
 * 不如在页面上说清楚「这个格式请下载后解压」并给下载入口。
 *
 * 安全边界：**从不落盘、从不执行**。条目名只当文本插入，路径里的 `../` 不会被解析，
 * 所以不存在 zip-slip。
 */
import type { Viewer } from './contract.ts'
import download from './download.ts'

/** 列表最多 5000 行：目录里十万个文件时，建 DOM 的代价比「看不全」更糟。 */
const MAX_ENTRIES = 5000

const viewer: Viewer = async (container, file, helpers) => {
  if (file.extension !== 'zip') {
    helpers.report(`「${file.extension}」需要专门的解码器，给出下载入口`)
    return download(container, file, helpers)
  }

  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file.bytes)

  interface Row {
    path: string
    directory: boolean
    size: number | null
  }
  const rows: Row[] = []
  zip.forEach((path, entry) => {
    // `_data.uncompressedSize` 是 JSZip 私有字段：拿不到就显示空，不猜。
    const data = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
    rows.push({ path, directory: entry.dir, size: data?.uncompressedSize ?? null })
  })
  rows.sort((left, right) => left.path.localeCompare(right.path))

  const table = document.createElement('table')
  table.style.cssText = 'border-collapse:collapse;width:100%;font-size:12.5px;background:#fff'
  const header = document.createElement('tr')
  for (const label of ['路径', '大小']) {
    const th = document.createElement('th')
    th.textContent = label
    th.style.cssText =
      'border:1px solid #e2e8ee;padding:6px 10px;text-align:left;background:#f4f6f8;position:sticky;top:0'
    header.append(th)
  }
  table.append(header)
  for (const row of rows.slice(0, MAX_ENTRIES)) {
    const tr = document.createElement('tr')
    const path = document.createElement('td')
    path.textContent = row.path
    path.style.cssText = 'border:1px solid #e2e8ee;padding:5px 10px;font-family:ui-monospace,monospace'
    if (row.directory) path.style.fontWeight = '650'
    const size = document.createElement('td')
    size.textContent = row.directory || row.size === null ? '' : formatBytes(row.size)
    size.style.cssText = 'border:1px solid #e2e8ee;padding:5px 10px;white-space:nowrap;text-align:right'
    tr.append(path, size)
    table.append(tr)
  }
  const wrapper = document.createElement('div')
  wrapper.style.cssText = 'padding:16px;overflow:auto;height:100%;box-sizing:border-box'
  wrapper.append(table)
  container.replaceChildren(wrapper)

  helpers.report(
    `共 ${rows.length} 项${rows.length > MAX_ENTRIES ? `（已显示前 ${MAX_ENTRIES} 项）` : ''}`,
  )
  return undefined
}

function formatBytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

export default viewer
