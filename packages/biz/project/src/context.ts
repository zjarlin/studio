// 业务项目上下文（`iot_project`）的唯一实现。
//
// 归属：项目是**业务**维度，不是平台底座，所以放 `packages/biz/project`，
// 由 `biz/iot`、`biz/scada-ui` 与宿主壳共同消费，不允许任何一方再留副本。
//
// 租户与项目是两层：项目永远是某个租户**内部**的子维度（后端 `iot_scada_*` 的主键就是
// `(project_id, tenant_id)`）。所以这里用 `租户/用户` 作为身份键，切换租户后旧项目上下文整体失效，
// 绝不允许把上一个租户的 project id 带去打下一个租户的接口。
import { reactive } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'
import request from '@ui-kit/http'
import { getTenantId, getVisitTenantId, useUserStore } from '@ui-kit/host'

export interface BusinessProject {
  id: string
  name: string
}

/** 项目管理页由 `iot` 包以 `v-meta` 声明，路由名由权限元数据装配。 */
export const PROJECT_MANAGEMENT_ROUTE = 'IotProjectGenerated'

export const projectContext = reactive({
  id: '',
  projects: [] as BusinessProject[],
  ready: false,
  loading: false,
  error: ''
})

/** 当前身份键：租户 + 用户。变化即意味着项目上下文必须整体重建。 */
let identity = ''
let pending: Promise<void> | undefined

const storageKey = (key: string) => `project-context:${key}`

function readStored(key: string): string {
  try {
    return sessionStorage.getItem(storageKey(key)) ?? ''
  } catch {
    return ''
  }
}

function writeStored(key: string, id: string): void {
  try {
    sessionStorage.setItem(storageKey(key), id)
  } catch {
    // 隐私模式写入失败不影响当前会话。
  }
}

/**
 * 身份键里的租户必须是**被访问租户**（`visit-tenant-id`），不是登录租户。
 *
 * 项目列表与 `project-id` 都在被访问租户的数据域内取；超管把被访问租户切到 B 之后，
 * 用登录租户拼键会得到同一个键，旧项目清单会被当成"仍然有效"继续留用 —— 于是把
 * A 租户的 project id 打进 B 租户的请求。单租户部署两者相等，行为不变。
 */
function currentIdentity(): string {
  const user = useUserStore().user
  const tenant = getVisitTenantId() || getTenantId() || '1'
  return `${tenant}/${user.id}`
}

/**
 * 该路由是否必须有当前项目。
 *
 * 登录、系统管理、个人中心与项目自身的管理页可以在未选项目时访问；
 * 其余业务页（设备、组态、告警……）都需要项目上下文。
 */
export function requiresProject(route: Pick<RouteLocationNormalized, 'path'>) {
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

/** 清空当前上下文（切换租户、退出登录时调用）。 */
export function resetProjectContext(): void {
  identity = ''
  pending = undefined
  Object.assign(projectContext, { id: '', projects: [], ready: false, loading: false, error: '' })
}

export async function loadProjects(force = false) {
  const key = currentIdentity()
  if (identity !== key) {
    // 租户/用户变了：上一个上下文（尤其是 project id）一律作废，重新拉取。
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
      projectContext.projects = (Array.isArray(projects) ? projects : []).map((project) => ({
        ...project,
        id: String(project.id)
      }))
      // 未选过项目或原选择已不可访问时，默认选中第一个可访问项目。
      const selected = projectContext.projects.some((project) => project.id === projectContext.id)
      if (!selected && projectContext.projects.length) {
        const stored = readStored(key)
        const preferred =
          projectContext.projects.find((project) => project.id === stored) ||
          projectContext.projects[0]
        projectContext.id = preferred.id
        writeStored(key, preferred.id)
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

/** 直接指定当前项目（无 URL 承载项目标识的宿主，例如单项目部署与画布启动前补齐）。 */
export function setActiveProject(id: string): void {
  if (!id || projectContext.id === id) return
  projectContext.id = id
  writeStored(currentIdentity(), id)
}

/**
 * 保证业务页打开前已经有项目标识。
 *
 * 优先用本页签记住的项目，其次用后端返回的第一个可访问项目；
 * 无项目时返回空字符串，由页面显示「项目不可用」。
 */
export function ensureProjectContext(): Promise<string> {
  if (projectContext.id) return Promise.resolve(projectContext.id)
  return loadProjects().then(() => projectContext.id)
}

export function projectForRoute(route: Pick<RouteLocationNormalized, 'query'>) {
  const id = typeof route.query.project === 'string' ? route.query.project : ''
  return projectContext.projects.find((project) => project.id === id)
}

export function preferredProject() {
  const stored = readStored(identity || currentIdentity())
  return (
    // 记住上次选择；首次进入默认选中第一个可访问项目，不再要求手动选择。
    projectContext.projects.find((project) => project.id === (projectContext.id || stored))?.id ||
    projectContext.projects[0]?.id ||
    ''
  )
}

/**
 * 让 URL 里的 `?project=` 成为当前项目。
 *
 * 只在链接**显式带了项目**时生效：没带就尊重上下文（单项目宿主不把项目写进 URL，
 * 上下文就是唯一真相源）；带了但解析不出可访问项目时保持原样，由页面显示「项目不可用」，
 * 不静默切换到别的项目 —— 那会让用户以为自己打开了链接指向的那一个。
 */
export function acceptProjectRoute(route: RouteLocationNormalized) {
  if (typeof route.query.project !== 'string' || !route.query.project) return
  const project = projectForRoute(route)
  if (!project) return
  projectContext.id = project.id
  writeStored(identity || currentIdentity(), project.id)
}

/** 该路由是否用 query 承载项目标识（组态工作台这类多项目并存的工作区）。 */
function routeCarriesProject(route: Pick<RouteLocationNormalized, 'path' | 'query'>) {
  return 'project' in route.query || route.path.startsWith('/scada')
}

export async function selectProject(router: Router, id: string) {
  const route = router.currentRoute.value
  if (!id || route.query.project === id) return
  if (!routeCarriesProject(route)) {
    // 普通业务页不往 URL 里塞 project：切换只改上下文，页面按新项目重新取数。
    setActiveProject(id)
    return
  }
  const query = { ...route.query, project: id }
  // 项目切换沿用页面和工具，清理属于旧项目的资源选择。
  for (const key of ['view', 'device', 'deviceTab', 'id', 'page', 'pageNo']) delete query[key]
  const failure = await router.push({ path: route.path, query, hash: route.hash })
  // 导航被页面拦下（未保存的草稿确认取消）时不能偷偷改上下文，
  // 否则 URL 还是旧项目、上下文已是新项目，工作台会判定「项目不可用」。
  if (!failure) setActiveProject(id)
}
