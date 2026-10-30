/**
 * 实时面板的自动刷新倒计时。间隔写死在一处，界面和倒计时不会各说一套。
 */
export const AUTO_REFRESH_INTERVAL_MS = 3000

/** 剩余秒数：向上取整，避免出现 0 秒却还没刷新的错觉；进行中的刷新显示 0。 */
export function remainingSeconds(dueAt, now = Date.now()) {
  if (!dueAt) {
    return 0
  }
  return Math.max(0, Math.ceil((dueAt - now) / 1000))
}
