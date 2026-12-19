export interface HeaderVisibilityInput {
  collapsed: boolean
  autoHide: boolean
  mobile: boolean
  pointerInside: boolean
  focusInside: boolean
  manualReveal?: boolean
}

/** 顶栏是否应显示；手动收起始终优先，移动端不启用悬浮自动隐藏。 */
export function isHeaderVisible(input: HeaderVisibilityInput): boolean {
  if (input.collapsed) return false
  if (!input.autoHide || input.mobile) return true
  return input.pointerInside || input.focusInside || input.manualReveal === true
}

/** 自动隐藏时顶栏以浮层显示，避免鼠标经过顶部时把页面内容一起推下去。 */
export function isHeaderOverlay(input: Pick<HeaderVisibilityInput, 'collapsed' | 'autoHide' | 'mobile'>): boolean {
  return input.autoHide && !input.mobile && !input.collapsed
}
