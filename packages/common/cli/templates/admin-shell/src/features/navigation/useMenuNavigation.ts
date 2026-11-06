import { ref } from 'vue'
import { router, availablePagePaths, installMenuRoutes } from '@/router'
import { appConfig } from '@/config'
import request from '@/config/axios'
import { accountState, loadProfile } from '@/features/account/account'
import { setDictMap } from '@/utils/dict'
import { t } from '@/locales'
import { buildNavigation, type MenuRecord, type NavigationItem } from './catalog.mjs'
import { applyMenuAccess } from './access'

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
  const refreshNavigation = async () => {
    try {
      await loadProfile()
      await loadDictionaries()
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
    }
  }
  return { navigation, navigationError, refreshNavigation }
}
