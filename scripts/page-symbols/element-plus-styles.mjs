/**
 * Element Plus 组件样式之间并非全部由组件 CSS 自动带入。
 *
 * `ElDialog`/`ElDrawer`/`ElMessageBox` 的浮层容器都要用 `el-overlay.css` 提供
 * `position:fixed` 与 `z-index`；只按标签收集组件名会漏掉这份依赖，模态框里的
 * 按钮就会被下面的表格命中。这里维护需要显式补齐的样式闭包。
 */
export const ELEMENT_PLUS_STYLE_DEPENDENCIES = Object.freeze({
  'el-dialog': Object.freeze(['el-overlay']),
  'el-drawer': Object.freeze(['el-overlay']),
  'el-message-box': Object.freeze(['el-overlay'])
})

/** 返回包含传递依赖的新集合，不修改调用方传入的集合。 */
export function withElementPlusStyleDependencies(names) {
  const result = new Set(names)
  const pending = [...result]
  while (pending.length) {
    for (const dependency of ELEMENT_PLUS_STYLE_DEPENDENCIES[pending.pop()] ?? []) {
      if (result.has(dependency)) continue
      result.add(dependency)
      pending.push(dependency)
    }
  }
  return result
}
