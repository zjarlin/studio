import { computed, onBeforeUnmount, onMounted, ref, watchEffect, type InjectionKey } from 'vue'
import { useRoute } from 'vue-router'
import { appConfig, settings } from '@ui-kit/host/config'
import { menuAccessPending, menuAssemblyError } from '@ui-kit/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { useMenuNavigation } from '@ui-kit/features/navigation/useMenuNavigation'
import { t } from '@ui-kit/locales/index.ts'

export const LAYOUT_SESSION: InjectionKey<ReturnType<typeof useLayoutSession>> = Symbol('layout.session')

/** 导航、重试入口与文档标题属于已登录会话，切换页面壳时不重新装配。 */
export function useLayoutSession() {
  const navigation = useMenuNavigation()
  const reloadNavigation = () => { void navigation.refreshNavigation({ reload: true }) }
  onMounted(() => {
    window.addEventListener(MENUS_CHANGED_EVENT, reloadNavigation)
    void navigation.refreshNavigation()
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

/** 窄屏断点：与 styles/shell.css 里的 `@media (max-width: 767px)` 必须一致。 */
const MOBILE_QUERY = '(max-width: 767px)'

/**
 * 壳的窗口状态：侧栏折叠 / 移动端抽屉 / 全屏。
 *
 * 只放「布局自身」的状态，导航树、页签、设置抽屉都归各自的模块：
 * - 折叠真相源是宿主偏好 `settings.collapsed`（刷新后保持），移动端不改偏好；
 * - 三个监听器随本组合式挂载/卸载，壳组件只消费状态，不各自 addEventListener。
 */
export function useShellLayout() {
  const mobileMenuOpen = ref(false)
  const isMobile = ref(false)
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

  const updateViewport = () => {
    isMobile.value = window.matchMedia(MOBILE_QUERY).matches
  }
  const updateFullscreen = () => {
    fullscreen.value = Boolean(document.fullscreenElement)
  }
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeMobileMenu()
  }

  onMounted(() => {
    updateViewport()
    window.addEventListener('resize', updateViewport)
    window.addEventListener('keydown', onKeydown)
    document.addEventListener('fullscreenchange', updateFullscreen)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('resize', updateViewport)
    window.removeEventListener('keydown', onKeydown)
    document.removeEventListener('fullscreenchange', updateFullscreen)
  })

  return { collapsed, isMobile, mobileMenuOpen, fullscreen, toggleMenu, toggleFullscreen, closeMobileMenu }
}
