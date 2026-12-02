import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { appConfig, settings } from '@ui-kit/host/config'
import { menuAccessPending, menuAssemblyError } from '@ui-kit/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { useMenuNavigation } from '@ui-kit/features/navigation/useMenuNavigation'
import { hasSession } from '@zjarlin/system-auth/session'
import { t } from '@zjarlin/i18n/messages'
import { useIsMobile } from './viewport.ts'

/**
 * 导航、重试入口与文档标题属于已登录会话，切换页面壳时不重新装配。
 *
 * **在会话外是空转的**：宿主根组件（`ui/src/App.vue`）在所有路由上都会调它一次，
 * 包括登录页。没有会话时装配必然失败（`loadProfile()` 返回 `null`，权限快照缺失），
 * 还会连着做 1.2 / 2.4 / 4s 三次重试，把「还没登录」渲染成一片错误日志。
 * 所以刷新与重试都以 `hasSession()` 为闸门，而不是靠调用方记得别挂载。
 */
export function useLayoutSession() {
  const navigation = useMenuNavigation()
  const reloadNavigation = () => {
    if (hasSession()) void navigation.refreshNavigation({ reload: true })
  }
  onMounted(() => {
    window.addEventListener(MENUS_CHANGED_EVENT, reloadNavigation)
    if (hasSession()) void navigation.refreshNavigation()
  })
  onBeforeUnmount(() => window.removeEventListener(MENUS_CHANGED_EVENT, reloadNavigation))

  const route = useRoute()
  const title = computed(() => settings.title.trim() || appConfig.title)
  const pageTitle = computed(() => {
    if (route.name === 'not-found') {
      if (menuAccessPending.value) return t('app.pageLoading')
      if (menuAssemblyError.value) return t('app.navigationFailed')
    }
    return t(String(route.meta.titleKey || 'app.home'))
  })
  watchEffect(() => { document.title = `${pageTitle.value} - ${title.value}` })
  return { ...navigation, title, pageTitle }
}

/**
 * 壳的窗口状态：侧栏折叠 / 移动端抽屉 / 全屏。
 *
 * 只放「布局自身」的状态，导航树、页签、设置抽屉都归各自的模块：
 * - 折叠真相源是宿主偏好 `settings.collapsed`（刷新后保持），移动端不改偏好；
 * - 视口断点在 `viewport.ts`（登录页也要用同一个判据），键盘与全屏监听器随本组合式
 *   挂载/卸载，壳组件只消费状态，不各自 addEventListener。
 */
export function useShellLayout() {
  const mobileMenuOpen = ref(false)
  // 断点与「首帧就给出真实视口」都在 `viewport.ts`：登录页（壳外）也要用同一个判据，
  // 两处各写一份 `matchMedia('(max-width: 767px)')` 时改一处漏一处不会报错。
  const isMobile = useIsMobile()
  const fullscreen = ref(false)
  // 移动端侧栏是覆盖层抽屉，不能沿用桌面折叠：折叠 = 无侧栏，抽屉 = 有侧栏。
  const collapsed = computed(() => settings.collapsed && !isMobile.value)

  const closeMobileMenu = () => {
    mobileMenuOpen.value = false
  }

  const toggleMenu = () => {
    if (isMobile.value) {
      mobileMenuOpen.value = !mobileMenuOpen.value
      return
    }
    settings.collapsed = !settings.collapsed
  }

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    await document.documentElement.requestFullscreen()
  }

  const updateFullscreen = () => {
    fullscreen.value = Boolean(document.fullscreenElement)
  }
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeMobileMenu()
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown)
    document.addEventListener('fullscreenchange', updateFullscreen)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown)
    document.removeEventListener('fullscreenchange', updateFullscreen)
  })

  return { collapsed, isMobile, mobileMenuOpen, fullscreen, toggleMenu, toggleFullscreen, closeMobileMenu }
}
