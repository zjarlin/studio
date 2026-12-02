import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/**
 * 窄屏断点：**全仓唯一一处**。`styles/shell.css` 的媒体查询与这里必须逐字一致
 * （`@media (max-width: 767px)`），所以样式改动要跟着改这个常量。
 *
 * 为什么把它单独成文件：断点此前同时长在 `useShellLayout`（壳的窗口状态）与
 * 「登录页该渲染哪一套」两处，两处各写一个 `'(max-width: 767px)'` 字面量时，
 * 改一处漏一处不会报错 —— 症状是「手机进了壳，登录页却还是桌面双栏」。
 */
export const MOBILE_QUERY = '(max-width: 767px)'

/**
 * 当前视口是否窄屏（`<= MOBILE_QUERY`）。
 *
 * 首帧就给出真实值：等到 `onMounted` 再改会让桌面偏好（顶部 / 双栏菜单）
 * 在手机上闪一下再退回侧栏。SSR / 单测没有 `window` 时按桌面处理。
 *
 * 监听 `change` 而不是 `resize`：`matchMedia` 的 `change` 只在跨越断点时触发一次，
 * 拖动窗口不会再跑一堆与断点无关的重排回调。
 */
export function useIsMobile(): Ref<boolean> {
  const query =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_QUERY)
      : undefined
  const isMobile = ref(query?.matches ?? false)

  const update = () => {
    isMobile.value = query?.matches ?? false
  }
  onMounted(() => {
    update()
    query?.addEventListener('change', update)
  })
  onBeforeUnmount(() => {
    query?.removeEventListener('change', update)
  })
  return isMobile
}
