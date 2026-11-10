/**
 * 路由切换进度条（nprogress）。
 *
 * 只依赖 nprogress 与当前主题的 CSS 变量 `--el-color-primary`，与宿主 router 解耦：
 * 宿主自己在导航守卫里调 `start()` / `done()`，因此可以放进 ui-kit 共用。
 */
import { nextTick, unref } from 'vue'
import { useCssVar } from '@vueuse/core'
import type { NProgressOptions } from 'nprogress'
import NProgress from 'nprogress'
import 'nprogress/nprogress.css'

export const useNProgress = () => {
  NProgress.configure({ showSpinner: false } as NProgressOptions)

  const primaryColor = useCssVar('--el-color-primary', document.documentElement)

  const paintBar = async () => {
    await nextTick()
    const bar = document.getElementById('nprogress')?.querySelector<HTMLElement>('.bar')
    if (bar) {
      bar.style.background = unref(primaryColor.value) ?? ''
    }
  }

  void paintBar()

  return {
    start: () => NProgress.start(),
    done: () => NProgress.done()
  }
}
