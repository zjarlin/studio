import { ref } from 'vue'
import { router, availablePagePaths, installMenuRoutes } from '@ui-kit/host/router'
import { appConfig } from '@ui-kit/host/config'
import request from '@ui-kit/config/axios'
import { accountState, loadProfile } from '@ui-kit/features/account/account'
import { setDictMap } from '@ui-kit/utils/dict'
import { t } from '@ui-kit/locales'
import { buildNavigation, type MenuRecord, type NavigationItem } from './catalog.mjs'
import {
  applyMenuAccess,
  beginMenuAssembly,
  beginMenuRetries,
  endMenuRetries,
  failMenuAssembly,
  finishMenuAssembly
} from './access'

/**
 * 装配失败后的自动重试间隔（只对网络/服务端暂时不可用重试，401 不重试）。
 *
 * 实测后端容器重启窗口约 4s（部署时刻 05:37:19 起 502，05:37:23 恢复），
 * 累计 1.2 + 2.4 + 4 = 7.6s 足以盖住一次滚动发布；再久就该让用户看到错误态了。
 */
const RETRY_DELAYS_MS = [1200, 2400, 4000]

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 会话失效（401）不重试：拦截器已经把会话清掉，重试只会再拿一次 401。 */
const sessionExpired = (error: unknown): boolean => {
  const failure = error as { status?: number; code?: number | string }
  return failure?.status === 401 || Number(failure?.code) === 401
}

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
  // 401 失败不重试（见下面的 refreshNavigationWithRetry）。
  let failedBySession = false
  const refreshNavigation = async (options: { reload?: boolean } = {}) => {
    failedBySession = false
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
      // 先等首帧导航落定，再按「用户真正打开的那个地址」重解析。
      //
      // ADMINLAYOUT 在首次导航完成之前就挂载并触发这里，此时 `currentRoute` 还是初始的
      // `/`（`name === undefined`）。直接拿它 replace 会把正在进行的深层地址导航
      // 以 `NAVIGATION_ABORTED` 中止，随后入口门把用户送去首页 ——
      // 表现就是「刚进 app 打开 #/iot/device 却被弹回 #/home」，且只在首屏慢
      // （弱网、手机、兜底页 chunk 加载慢）时出现。
      await router.isReady()
      const current = router.currentRoute.value
      await router.replace(current.fullPath)
      navigation.value = buildNavigation(menus, availablePagePaths)
      navigationError.value = ''
    } catch (error) {
      // 装配失败：菜单为空。此时「没有匹配路由」是取数失败，不是页面不存在 ——
      // 兜底路由必须显示错误态，不能把后端 502/断网渲染成 404。
      installMenuRoutes([])
      applyMenuAccess([], [])
      navigation.value = []
      navigationError.value = t('app.navigationFailed')
      failMenuAssembly(navigationError.value)
      failedBySession = sessionExpired(error)
    } finally {
      // 无论成功失败都要收尾：失败时菜单为空，兜底路由从这一刻起才是真正的 404。
      // 放在 replace 之后，是因为 replace 完成前当前地址仍解析在兜底路由上。
      finishMenuAssembly()
    }
  }

  /**
   * 带自动重试的装配。
   *
   * 线上真实场景：后端容器重启（部署）期间 `get-permission-info` 拿到 502，
   * 装配失败 → 兜底路由把深层地址渲染成 404，用户「刚进 app 就看到 404」。
   * 这类失败一两次重试就能自愈，不该让用户手动点「重新加载菜单」，
   * 更不该把服务端事故显示成「这个页面不存在」。
   *
   * 重试期间 `menuAccessPending` 仍为 true（继续显示骨架屏），
   * 只有全部重试都失败才交给兜底路由渲染错误态。
   */
  const refreshNavigationWithRetry = async (options: { reload?: boolean } = {}) => {
    // 重试窗口从第一次装配就开始，而不是等它失败之后再开：
    // 首次失败到第一次重试之间有 1.2s，这段空隙若不留着加载态，
    // 用户会先看到「菜单加载失败」闪一下再被纠正成页面内容。
    beginMenuRetries()
    try {
      await refreshNavigation(options)
      if (!navigationError.value || failedBySession) return
      for (const delay of RETRY_DELAYS_MS) {
        await sleep(delay)
        if (failedBySession) return
        await refreshNavigation({ reload: true })
        if (!navigationError.value) return
      }
    } finally {
      // 全部重试都失败才把错误态交给兜底路由；成功则清掉失败标记。
      endMenuRetries(Boolean(navigationError.value))
    }
  }

  return {
    navigation,
    navigationError,
    refreshNavigation: refreshNavigationWithRetry
  }
}
