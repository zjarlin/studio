/**
 * 物模型在文件与模型库之间的命名规则。
 *
 * 物模型是可复用的租户资产，导入/导出必须能稳定往返：导出文件名由模型键和版本组成，
 * 再导入时从文件名还原出合法模型键，用户不用重新想名字。
 */

/** 与后端 ModelDocumentStore.publish 的 `[A-Za-z_][A-Za-z0-9_.-]{0,127}` 保持一致（含长度上限）。 */
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

/** 与后端模型键校验保持一致：非法字符转下划线，数字开头补下划线，空值回退。 */
export function sanitizeModelKey(value) {
  let cleaned = String(value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[-.]+|[-.]+$/g, '')
    .replace(/_+$/g, '')
  if (!cleaned) return 'importedModel'
  if (!/^[A-Za-z_]/.test(cleaned)) cleaned = `_${cleaned}`
  return cleaned.slice(0, 128)
}

/** 导出文件名：`meter.v3.tm.json`；草稿没有版本时用 `meter.tm.json`。 */
export function modelFileName(key, version) {
  const base = sanitizeModelKey(key)
  return version ? `${base}.v${version}.tm.json` : `${base}.tm.json`
}

/** 从导入文件名还原模型键：去掉 `.tm.json`/`.json`，其余按后端规则清洗。 */
export function modelKeyFromFileName(fileName) {
  const base = String(fileName ?? '')
    .replace(/\.tm\.json$/i, '')
    .replace(/\.json$/i, '')
    .replace(/\.v\d+$/i, '')
  return sanitizeModelKey(base)
}

/** 浏览器端下载 JSON；放在这里避免每个编辑器各写一遍 Blob/a 标签。 */
export function downloadJsonFile(fileName, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

/** 文件名是否已经是合法模型键（用于判断导入时是否需要提示用户改键）。 */
export function isValidModelKey(value) {
  return KEY_PATTERN.test(String(value ?? '').trim())
}
