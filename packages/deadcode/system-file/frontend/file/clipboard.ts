/**
 * 把一段文本写进剪贴板，失败时**抛出**而不是静默。
 *
 * ## 为什么需要兜底
 *
 * `navigator.clipboard` 只在**安全上下文**（https，或 http + localhost）里存在。
 * 现场常见两种打开方式恰好都不是安全上下文：内网 `http://192.168.31.252:48226/`、
 * 以及反向代理只做 http 的 IP 直连。那时 `navigator.clipboard` 是 `undefined`，
 * 直接 `.writeText(...)` 会抛 `TypeError`，而调用方如果只写 `.then(成功提示)`
 * 就变成「什么都没复制，却弹出复制成功」—— 用户拿到的是一片空白，还以为是自己粘错了。
 *
 * 兜底走 `document.execCommand('copy')` + 一个屏幕外 `textarea`：这条路在非安全
 * 上下文里仍然有效，Element Plus 之外的项目（本仓 `element-picker`）已经在用同一形状。
 *
 * 只在**两条路都失败**时抛错，让调用方给出「请手动选中复制」这类可执行的提示。
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (text.length === 0) {
    throw new Error('没有可复制的文本')
  }
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
  if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text)
      return
    } catch {
      // 权限被拒（非用户手势、iframe 策略、浏览器设置）时落到 execCommand。
    }
  }
  if (copyWithExecCommand(text)) {
    return
  }
  throw new Error('浏览器拒绝写入剪贴板')
}

/** `document.execCommand('copy')` 那条老路；环境不支持时回 `false`。 */
function copyWithExecCommand(text: string): boolean {
  if (typeof document === 'undefined') {
    return false
  }
  const area = document.createElement('textarea')
  area.value = text
  // `readonly` 避免移动端弹键盘；`position:fixed` + 透明避免页面跳动。
  area.readOnly = true
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  document.body.append(area)
  try {
    area.select()
    area.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}
