/**
 * 物模型在文件与模型库之间的命名规则。
 *
 * 物模型是可复用的租户资产，导出文件名由模型键和版本组成，便于外部识别。
 *
 * 注意两个「键」不是一回事：
 * - **模型标识**（落库的 `model_key`）只由模型标题的中文转拼音派生，用户不可编辑；
 *   见 `@zjarlin/ui-foundation/value/name-identifier` 与 `thingModelDocument.modelKeyOfTitle`。
 * - 这里的 `sanitizeModelKey` 只用于**导出文件名**的字符清洗（文件名不能带中文/空格），
 *   不参与任何标识生成，也不回写到模型键。
 */

/** 与后端 ModelDocumentStore.publish 的 `[A-Za-z_][A-Za-z0-9_.-]{0,127}` 保持一致（含长度上限）。 */
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

/** 导出文件名清洗（**不生成模型标识**）：非法字符转下划线，数字开头补下划线，空值回退。 */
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

/** 浏览器端下载 JSON；放在这里避免每个编辑器各写一遍 Blob/a 标签。 */
export function downloadJsonFile(fileName, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

/** 是否是合法模型键形态（用于提示「标题派生不出可用标识」）。 */
export function isValidModelKey(value) {
  return KEY_PATTERN.test(String(value ?? '').trim())
}
