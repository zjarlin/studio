import { ref, watch, type ComputedRef, type Ref } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'
import {
  applyTabCommand,
  closeTab as closeTabOf,
  tabKeyOf,
  upsertTab,
  withPinnedHome
} from './pageTabs.mjs'

export interface PageTab {
  /** 页签身份：路由路径。页面内部 query 变化只更新落点，不再新开页签。 */
  key: string
  /** 该页签最近一次落点（含 query），点页签回到这里。 */
  path: string
  title: string
  icon: string
}

interface HomePage {
  path: string
  title: string
  icon: string
}

interface UsePageTabsOptions {
  /** 可选的标签页持久化键；提供后按会话恢复与保存。 */
  storageKey?: string
  route: RouteLocationNormalizedLoaded
  router: Router
  /** 首页页签来源（路由装配给出的首页描述）。 */
  home: Ref<HomePage | null> | ComputedRef<HomePage | null>
  /** 当前页面标题（已翻译），用于页签文案。 */
  pageTitle: () => string
  /** 路由切换时的壳副作用（关闭移动端抽屉）；与页签无关的由布局自己处理。 */
  onRouteChange?: () => void
}

/**
 * 多页签状态：身份解析、首页固定、批量关闭与刷新计数。
 *
 * 纯函数在 ./pageTabs.mjs；这里只把路由与刷新计数接起来，
 * 布局因此不需要知道页签内部结构，只负责渲染与转发命令。
 */
export function usePageTabs(options: UsePageTabsOptions) {
  const { route, router, home, pageTitle } = options
  // 页签「刷新」不改页签内容，只换缓存 key，让 KeepAlive 重建当前页面。
  const refreshVersion = ref(0)
  const tabs = ref<PageTab[]>([])
  if (options.storageKey && typeof sessionStorage !== 'undefined') {
    try {
      const saved = JSON.parse(sessionStorage.getItem(options.storageKey) || '[]')
      if (Array.isArray(saved)) {
        tabs.value = saved.filter(
          (tab) =>
            typeof tab?.path === 'string' &&
            tab.path.startsWith('/') &&
            tab.key === router.resolve(tab.path).path
        )
      }
    } catch (error) {
      console.warn('页签恢复失败', error)
    }
  }
  watch(tabs, (value) => {
    if (!options.storageKey || typeof sessionStorage === 'undefined') {
      return
    }
    try {
      sessionStorage.setItem(options.storageKey, JSON.stringify(value))
    } catch (error) {
      console.warn('页签保存失败', error)
    }
  })

  watch(
    home,
    (current, previous) => {
      tabs.value = withPinnedHome(
        tabs.value,
        current ? { path: current.path, title: current.title, icon: current.icon } : null,
        previous ? { path: previous.path } : null
      )
    },
    { immediate: true }
  )

  // 必须同时盯 route.name：菜单路由是异步装配的，直接访问深层地址时首帧先命中兜底路由，
  // 装配完成后 path/fullPath 没变、只有 name 与 meta 变了 —— 只盯 fullPath 会让
  // 「刷新后页签消失，再点一下才出现」。
  watch(
    [() => route.fullPath, () => route.name, pageTitle],
    () => {
      options.onRouteChange?.()
      if (
        !pageTitle() ||
        !route.name ||
        route.name === 'not-found' ||
        (route.meta.hidden && !route.meta.showTab)
      ) {
        return
      }
      tabs.value = upsertTab(tabs.value, {
        key: tabKeyOf(route.path),
        path: route.fullPath,
        title: pageTitle(),
        icon: String(route.meta.icon || 'document')
      })
    },
    { immediate: true }
  )

  const closeTab = (key: string) => {
    const activeKey = tabKeyOf(route.path)
    const { tabs: next, next: fallback } = closeTabOf(tabs.value, key)
    tabs.value = next
    if (activeKey === key) {
      void router.push(fallback?.path || '/')
    }
  }

  const handleTabAction = (command: string, key: string) => {
    if (command === 'refresh') {
      refreshVersion.value += 1
      const tab = tabs.value.find((item) => item.key === key)
      void router.push(tab?.path || route.fullPath)
      return
    }
    if (command === 'closeCurrent') {
      closeTab(key)
      return
    }
    tabs.value = applyTabCommand(tabs.value, command, key, tabKeyOf(home.value?.path))
    const activeKey = tabKeyOf(route.path)
    if (!tabs.value.some((tab) => tab.key === activeKey)) {
      void router.push(tabs.value.at(-1)?.path || '/')
    }
  }

  return { tabs, refreshVersion, closeTab, handleTabAction }
}
