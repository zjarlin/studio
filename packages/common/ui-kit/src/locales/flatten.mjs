/**
 * 把嵌套词条对象摊成 water 宿主的扁平键表（`'iotAssembly.states.RUNNING'` 这种整串键）。
 *
 * 宿主的 vue-i18n 装了 `flatJson: true`，装配时会把整串键重新展开成嵌套结构，
 * 因此 `t()`（扁平查表 / 全局点名）与 `tm()`（取子树对象）都能命中同一份词条。
 * 这里只做纯转换，不读全局状态，便于单测。
 */
export const flattenMessages = (source, prefix = '') => {
  const output = {}
  const walk = (node, path) => {
    for (const [key, value] of Object.entries(node ?? {})) {
      const next = path ? `${path}.${key}` : key
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        walk(value, next)
      } else if (value !== undefined && value !== null) {
        output[next] = String(value)
      }
    }
  }
  walk(source, prefix)
  return output
}
