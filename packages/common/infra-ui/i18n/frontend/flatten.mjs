/**
 * 把嵌套词条对象摊成扁平键表（`'iotAssembly.states.RUNNING'` 这种整串键）。
 *
 * 为什么需要它：功能包习惯按领域嵌套写词条（`{ states: { RUNNING: '采集正常' } }`），
 * 而端口契约（`HostI18nPort.registerMessages`）只认扁平键 —— 整串键既能被
 * `t()` 直接查到，也能被装了 `flatJson: true` 的 vue-i18n 重新展开成嵌套结构供
 * `tm()` 取子树。转换放在功能包的 `cordis-plugin.ts` 装载点，一次摊平。
 *
 * 只做纯转换、不读全局状态：单测与独立预览都能直接调。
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
