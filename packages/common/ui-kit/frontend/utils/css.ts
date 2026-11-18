/**
 * 与样式系统交互的小工具：CSS 变量写入与命名风格互转。
 *
 * 应用壳与页面包都要在运行时改主题色、菜单宽度、标签栏高度，
 * 以前壳内和模板各存一份，现在只有这一处实现。
 */

/** 写 CSS 变量到指定元素（默认根元素），主题与字号切换共用。 */
export const setCssVar = (prop: string, val: string | number, dom: HTMLElement = document.documentElement) => {
  dom.style.setProperty(prop, String(val))
}

/**
 * 驼峰转连字符（用于把主题字段名映射成 CSS 变量名）。
 * @param str 需要转下划线的驼峰字符串
 */
export const humpToUnderline = (str: string): string => {
  return str.replace(/([A-Z])/g, '-$1').toLowerCase()
}

/**
 * 连字符转驼峰。
 * @param str 需要转驼峰的下划线字符串
 */
export const underlineToHump = (str: string): string => {
  if (!str) return ''
  return str.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
}
