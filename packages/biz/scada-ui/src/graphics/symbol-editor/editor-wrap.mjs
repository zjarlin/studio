// 编辑器换行策略：Monaco 的词级换行为整行计算断点，
// 「一行几十万字符」的矢量源码会让主线程卡住几十秒。
// 单行超过阈值就关掉换行让用户横向滚动——内容一样能读，输入不掉帧。
export const EDITOR_WRAP_MAX_LINE = 4000

/**
 * @param {string} value 编辑器内容
 * @param {number} [maxLine] 允许换行的最长单行；超过则不换行
 * @returns {'on' | 'off'} Monaco 的 wordWrap 取值
 */
export function editorWrapMode(value, maxLine = EDITOR_WRAP_MAX_LINE) {
  const text = String(value ?? '')
  let start = 0
  for (let index = 0; index <= text.length; index += 1) {
    if (index === text.length || text.charCodeAt(index) === 10) {
      if (index - start > maxLine) return 'off'
      start = index + 1
    }
  }
  return 'on'
}
