import { reactive } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'
import request from '@ui-kit/http'
import { getTenantId, useUserStore } from '@ui-kit/host'

export interface BusinessProject {
  id: string
  name: string
}

export const PROJECT_MANAGEMENT_ROUTE = 'IotProjectGenerated'

export const projectContext = reactive({
  id: '',
  projects: [] as BusinessProject[],
  ready: false,
  loading: false,
  error: ''
})
let identity = ''
let pending: Promise<void> | undefined

export function requiresProject(route: Pick<RouteLocationNormalized, 'path'>) {
  if (import.meta.env.MODE === 'official') return false
  return (
    !/^\/(login|social-login|auth-redirect|register|system|infra|profile|user|403|404|500)(\/|$)/i.test(
      route.path
    ) &&
    !/(^\/(?:views\/)?(iot|equipment)\/project(\/|$)|\/generated\/IotProject(\/|$))/i.test(
      route.path
    )
  )
}

/**
 * 项目列表只在固定时限内等待：接口卡住时路由必须继续，不能把整页锁在启动动画上。
 * 超时按失败处理，页面会提示并允许手动重试。
 */
const PROJECT_LOAD_TIMEOUT_MILLIS = 12_000

export async function loadProjects(force = false) {
  const user = useUserStore().user
  const key = `${getTenantId() || '1'}/${user.id}`
  if (identity !== key) {
    identity = key
    pending = undefined
    Object.assign(projectContext, { id: '', projects: [], ready: false, error: '' })
  }
  if (pending) return withTimeout(pending)
  if (projectContext.ready && !force) return
  projectContext.loading = true
  projectContext.error = ''
  pending = (async () => {
    try {
      let projects: BusinessProject[] = []
      try {
        projects = await request.get<BusinessProject[]>({ url: '/iot/project/accessible' })
      } catch (error) {
        // 项目列表拿不到时不让路由停在半路：记录错误、保持可用状态，页面自己提示并允许重试。
        if (identity === key) {
          projectContext.error = String((error as Error)?.message || error)
        }
        return
      }
      if (identity !== key) return
      projectContext.projects = projects.map((project) => ({ ...project, id: String(project.id) }))
      // 未选过项目或原选择已不可访问时，默认选中第一个可访问项目。
      const selected = projectContext.projects.some((project) => project.id === projectContext.id)
      if (!selected && projectContext.projects.length) {
        const stored = sessionStorage.getItem(`project-context:${key}`)
        const preferred =
          projectContext.projects.find((project) => project.id === stored) ||
          projectContext.projects[0]
        projectContext.id = preferred.id
        sessionStorage.setItem(`project-context:${key}`, preferred.id)
      }
      projectContext.ready = true
    } catch (error) {
      if (identity === key) projectContext.error = String((error as Error)?.message || error)
    } finally {
      if (identity === key) {
        projectContext.loading = false
        pending = undefined
      }
    }
  })()
  // 路由守卫 await 的是这一次的结果：请求失败/超时必须结束等待，
  // 否则 pending 会一直挂着，导航永远不完成，页面停在启动动画上。
  return withTimeout(pending)
}

function withTimeout(task: Promise<void>) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (projectContext.loading) {
        projectContext.error = '项目列表加载超时，请稍后重试'
      }
      resolve()
    }, PROJECT_LOAD_TIMEOUT_MILLIS)
    task.finally(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

export function projectForRoute(route: Pick<RouteLocationNormalized, 'query'>) {
  const id = typeof route.query.project === 'string' ? route.query.project : ''
  return projectContext.projects.find((project) => project.id === id)
}

export function preferredProject() {
  const stored = sessionStorage.getItem(`project-context:${identity}`)
  return (
    // 记住上次选择；首次进入默认选中第一个可访问项目，不再要求手动选择。
    projectContext.projects.find((project) => project.id === (projectContext.id || stored))?.id ||
    projectContext.projects[0]?.id ||
    ''
  )
}

export function acceptProjectRoute(route: RouteLocationNormalized) {
  const project = projectForRoute(route)
  if (project) {
    projectContext.id = project.id
    sessionStorage.setItem(`project-context:${identity}`, project.id)
  } else if (requiresProject(route)) {
    projectContext.id = ''
  }
}

export async function selectProject(router: Router, id: string) {
  const route = router.currentRoute.value
  if (route.query.project === id) return
  const query = { ...route.query, project: id }
  // 项目切换沿用页面和工具，清理属于旧项目的资源选择。
  for (const key of ['view', 'device', 'deviceTab', 'id', 'page', 'pageNo']) delete query[key]
  await router.push({ path: route.path, query, hash: route.hash })
}
