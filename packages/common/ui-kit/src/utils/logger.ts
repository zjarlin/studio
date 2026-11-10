/**
 * 控制台欢迎语/分组日志的着色打印。
 *
 * 原来只有 iot 应用壳有这份实现（100 行），但它与业务无关：只是 console 的
 * 样式字符串拼装。放在 ui-kit 后，其他宿主（脚手架生成的应用）也能直接用。
 *
 * 只导出应用真正会用的 `prettyPrimary` 一组能力，不再保留 `print`/`printBack`/
 * `prettyInfo` 等零调用分支——原文件里这些方法全仓从未被调用。
 */
type LogType = 'primary' | 'success' | 'info' | 'warn' | 'error' | 'default'

const COLORS: Record<LogType, string> = {
  primary: '#2d8cf0',
  success: '#19be6b',
  info: '#909399',
  warn: '#ff9900',
  error: '#f03f14',
  default: '#35495E'
}

export const typeColor = (type: LogType = 'default'): string => COLORS[type] ?? COLORS.default

/** 一段带底色边框的分组标题，值为数组时自动打印表格。 */
export const pretty = (type: LogType, title: string, text: unknown): void => {
  const color = typeColor(type)
  if (typeof text === 'object') {
    console.group('Console Group', title)
    console.log(
      `%c ${title}`,
      `background:${color};border:1px solid ${color};
        padding: 1px; border-radius: 4px; color: #fff;`
    )
    Array.isArray(text) ? console.table(text) : console.dir(text)
    console.groupEnd()
    return
  }
  console.log(
    `%c ${title} %c ${text} %c`,
    `background:${color};border:1px solid ${color};
      padding: 1px; border-radius: 4px 0 0 4px; color: #fff;`,
    `border:1px solid ${color};
      padding: 1px; border-radius: 0 4px 4px 0; color: ${color};`,
    'background:transparent'
  )
}

/** 启动横幅：`prettyPrimary('欢迎使用', appTitle)`。 */
export const prettyPrimary = (title: string, ...text: unknown[]): void => {
  text.forEach((item) => pretty('primary', title, item))
}
