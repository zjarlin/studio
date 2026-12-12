/**
 * 当前模型是否已从上游目录消失。
 *
 * 只在**目录已成功拿到**时判定（`models.length > 0`）：目录请求失败时列表为空，
 * 这时不能把「没拿到目录」误判成「模型不存在」，否则用户会在网络故障时被拦住。
 *
 * @param {string} modelCode
 * @param {readonly { id: string }[]} catalog
 * @returns {boolean}
 */
export function modelUnavailableInCatalog(modelCode, catalog) {
  const code = String(modelCode ?? '').trim()
  if (code.length === 0) return false
  if (!Array.isArray(catalog) || catalog.length === 0) return false
  return !catalog.some((item) => String(item?.id ?? '').trim() === code)
}
