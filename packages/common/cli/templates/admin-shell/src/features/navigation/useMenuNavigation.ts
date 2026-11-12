import { ref } from 'vue'
import { router, availablePagePaths, installMenuRoutes } from '@/router'
import { appConfig } from '@/config'
import request from '@/config/axios'
import { accountState, loadProfile } from '@/features/account/account'
import { setDictMap } from '@/utils/dict'
import { t } from '@/locales'
import { buildNavigation, type MenuRecord, type NavigationItem } from './catalog.mjs'
import { applyMenuAccess, beginMenuAssembly, finishMenuAssembly } from './access'

// 导航取数与路由装配归状态层，布局只负责展示与触发刷新。
export function useMenuNavigation() {
  const navigation = ref<NavigationItem[]>([])
  const navigationError = ref('')
  // 真实字典只加载一次；演示模式仍使用本地枚举，不请求后端。
  let dictLoaded = false
  const loadDictionaries = async () => {
    if (dictLoaded || appConfig.dataMode === 'demo') {
      return
    }
    try {
      const list = await request.get<unknown[]>({ url: '/system/dict-data/simple-list' })
      setDictMap(list)
      dictLoaded = true
    } catch (error) {
      // 字典失败不应阻断路由；保留枚举默认值，下次进入布局时重试。
      console.error('字典加载失败，保留默认枚举。', error)
    }
  }
  /**
   * 重新装配导航。
   *
   * `reload` 为 true 时强制重取身份与权限（菜单被编辑过、用户点了重试）：
   * 身份在同一会话里只加载一次，布局挂载时的刷新默认复用已加载的那份，
   * 避免登录成功后又把 profile + 权限 + 菜单声明同步重跑一遍。
   */
  const refreshNavigation = async (options: { reload?: boolean } = {}) => {
    // 装配期间兜底路由只显示加载态：此时「没有匹配路由」= 路由还没注册。
    beginMenuAssembly()
    try {
      // 资料与字典互不依赖：并行取，减少「菜单还没出来」的窗口。
      await Promise.all([loadProfile({ force: options.reload }), loadDictionaries()])
      const menus =
        appConfig.dataMode === 'demo'
          ? await request.get<MenuRecord[]>({ url: '/system/menu/list' })
          : accountState.permissionInfo?.menus ?? []
      installMenuRoutes(menus)
      applyMenuAccess(menus, availablePagePaths)
      const current = router.currentRoute.value
      await router.replace(current.redirectedFrom?.path === '/' ? '/' : current.fullPath)
      navigation.value = buildNavigation(menus, availablePagePaths)
      navigationError.value = ''
    } catch (error) {
      navigation.value = []
      installMenuRoutes([])
      applyMenuAccess([], [])
      navigationError.value = error instanceof Error ? error.message : t('app.navigationFailed')
    } finally {
      // 无论成功失败都要收尾：失败时菜单为空，兜底路由从这一刻起才是真正的 404。
      // 放在 replace 之后，是因为 replace 完成前当前地址仍解析在兜底路由上。
      finishMenuAssembly()
    }
  }
  return { navigation, navigationError, refreshNavigation }
}
