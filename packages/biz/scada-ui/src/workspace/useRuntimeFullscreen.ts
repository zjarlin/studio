import type { Ref } from 'vue'

/**
 * 运行态的浏览器全屏：只在用户手势内尽力申请，失败静默。
 *
 * 浏览器要求 requestFullscreen 来自用户手势。点「运行」「打开运行画面」时同步调用能生效；
 * 直接打开 mode=run 链接会被拒绝，此时保留右上角「全屏工作区」按钮作为唯一手动入口。
 * 抽成 composable 是为了不把宿主 API 细节继续堆进工作台容器。
 */
export function useRuntimeFullscreen(workspace: Ref<HTMLElement | undefined>) {
  async function requestRuntimeFullscreen() {
    if (document.fullscreenElement || !workspace.value) {
      return
    }
    try {
      await workspace.value.requestFullscreen()
    } catch {
      // 浏览器缺少手势或站点策略拒绝全屏时保持窗口态，不打断运行。
    }
  }

  /** 只回收本工作台占用的全屏，不影响宿主其他全屏元素。 */
  async function leaveRuntimeFullscreen() {
    if (document.fullscreenElement !== workspace.value) {
      return
    }
    try {
      await document.exitFullscreen()
    } catch {
      // 浏览器已自行退出全屏时忽略。
    }
  }

  return { requestRuntimeFullscreen, leaveRuntimeFullscreen }
}
