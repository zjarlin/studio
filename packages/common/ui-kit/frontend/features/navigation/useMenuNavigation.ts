import { sessionFailureOf } from '@zjarlin/system-auth/shared'
import { eachTree } from '@zjarlin/tree-kit/shared'
import request from '@ui-kit/config/axios'
import { accountState, loadProfile } from '@ui-kit/features/account/account'
import { appConfig } from '@ui-kit/host/config'
import { availablePagePaths, installMenuRoutes, router } from '@ui-kit/host/router'
import { t } from '@zjarlin/i18n/messages'
import { ref } from 'vue'
import {
    applyMenuAccess,
    beginMenuAssembly,
    beginMenuRetries,
    endMenuRetries,
    failMenuAssembly,
    finishMenuAssembly
} from './access'
import {
    buildNavigation,
    markDeprecatedSystemMenus,
    type MenuRecord,
    type NavigationItem
} from './catalog.mjs'
import { needsRouteRefresh } from './route-refresh.mjs'

/**
 * 装配失败后的自动重试间隔（只对网络/服务端暂时不可用重试，401 不重试）。
 *
 * 实测后端容器重启窗口约 4s（部署时刻 05:37:19 起 502，05:37:23 恢复），
 * 累计 1.2 + 2.4 + 4 = 7.6s 足以盖住一次滚动发布；再久就该让用户看到错误态了。
 */
const RETRY_DELAYS_MS = [1200, 2400, 4000]

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * 会话失效不重试（判据见 `sessionFailureOf`：401，以及传输层判定为租户分叉的 403）。
 *
 * 401：拦截器已经把会话清掉，重试只会再拿一次 401。
 * 租户分叉的 403：传输层在抛错前已经试过「续期 + 重放」，仍分叉说明刷新令牌也救不回来，
 * 再按 1.2/2.4/4s 打三遍只会把日志与红条刷满（2026-11-30 实测的 403 风暴就是这里）。
 * **普通业务 403 不在这个判据里**：它可能是一次临时拒绝，重试与否也不该由装配层决定。
 */
const sessionExpired = sessionFailureOf

interface RuntimeResourceEntry {
    code: string
    label: string
    metadataEditable?: boolean
    menu?: {
        name?: string
        path?: string
        parent?: string
        icon?: string
        sort?: number
        visible?: boolean
    }
}

/**
 * 菜单树摊平成一维，父节点总在子节点之前。
 *
 * 回填 `parentId` 是这里唯一不能省的一步：运行期拼进来的资源菜单可能只给了 `children`
 * 而没给 `parentId`（它是从后端行派生的，某些分支会缺），后续按 `parentId` 判断
 * 「挂在哪个目录下」时就会落空。父级的来源用 `eachTree` 的上下文，比自己维护
 * 一张「子 → 父」表更省事，也不会因为重复 id 而串味。
 */
const flattenMenus = (menus: readonly MenuRecord[]): MenuRecord[] => {
    const rows: MenuRecord[] = []
    eachTree(menus, (item, { parent }) => {
        rows.push(item.parentId === undefined && parent !== undefined
            ? { ...item, parentId: parent.id }
            : { ...item })
    })
    return rows
}

/** 运行期资源就是菜单声明，页面组件统一复用 RuntimeData。 */
const appendRuntimeResourceMenus = (
    menus: readonly MenuRecord[],
    resources: readonly RuntimeResourceEntry[],
): MenuRecord[] => {
    const usable = resources.filter((resource) => resource.code && resource.menu?.visible !== false)
    if (!usable.length) return [...menus]

    const rows = flattenMenus(menus)
    const result = [...menus]
    const syntheticParents = new Map<string, string>()
    const findParent = (name: string): MenuRecord | undefined =>
        rows.find((row) => {
            if (row.name !== name) return false
            const type = Number(row.type)
            return type === 1 || (!Number.isFinite(type) && !row.component)
        })
    const usedPaths = new Set(rows.map((row) => row.path))
    const parentIds = new Map<string, string | number>()

    for (const resource of usable) {
        const parentName = resource.menu?.parent?.trim() || '基础设施'
        const parent = findParent(parentName)
        let parentId = parent?.id
        if (parentId === undefined) {
            const syntheticId = syntheticParents.get(parentName) ?? `runtime-directory:${parentName}`
            syntheticParents.set(parentName, syntheticId)
            parentId = syntheticId
            if (!rows.some((row) => String(row.id) === syntheticId)) {
                const synthetic: MenuRecord = {
                    id: syntheticId,
                    parentId: 0,
                    name: parentName,
                    path: parentName === '基础设施' ? 'runtime-data' : `runtime-${resource.code}`,
                    icon: 'ep:collection',
                    type: 1,
                    visible: true,
                    sort: 9000,
                    alwaysShow: true,
                }
                rows.push(synthetic)
                result.push(synthetic)
            }
        }
        parentIds.set(parentName, parentId)
    }

    for (const resource of usable) {
        const menu = resource.menu ?? {}
        const basePath = menu.path?.trim() || resource.code
        const path = usedPaths.has(basePath) ? `resource-${resource.code}` : basePath
        usedPaths.add(path)
        result.push({
            id: `runtime-resource:${resource.code}`,
            parentId: parentIds.get(menu.parent?.trim() || '基础设施'),
            name: menu.name?.trim() || resource.label || resource.code,
            path,
            icon: menu.icon || 'ep:grid',
            sort: Number.isFinite(menu.sort) ? menu.sort : 0,
            type: 2,
            visible: menu.visible !== false,
            keepAlive: true,
            component: 'data/index',
            componentName: 'RuntimeData',
            runtimeResource: resource.code,
        })
    }
    return result
}

// 导航取数与路由装配归状态层，布局只负责展示与触发刷新。
export function useMenuNavigation() {
    const navigation = ref<NavigationItem[]>([])
    const navigationError = ref('')
    const loadRuntimeResources = async (): Promise<RuntimeResourceEntry[]> => {
        if (appConfig.dataMode === 'demo') return []
        try {
            const result = await request.get<RuntimeResourceEntry[]>({ url: '/runtime-crud/resources', mode: 'api' })
            return Array.isArray(result) ? result : []
        } catch (error) {
            // 老后端没有运行期资源端点时，不应让已有系统菜单整体失效。
            console.warn('运行期资源菜单加载失败，保留系统菜单。', error)
            return []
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
        let failureKey = 'app.navigationPermissionFailed'
        try {
            // 资料与字典互不依赖：并行取，减少「菜单还没出来」的窗口。
            //
            // 字典**不在这里预热**：它属于 `system-dict`，由那个包的 Cordis 插件
            // 自己拉（`system-dict/options`）。导航只关心菜单与路由 —— 让 ui-kit 去调
            // 字典包会把 `common → system` 变成一条双向边（包级门禁实测成环）。
            const [runtimeResources] = await Promise.all([
                loadRuntimeResources(),
                loadProfile({ force: options.reload }),
            ])
            const baseMenus =
                appConfig.dataMode === 'demo'
                    ? await request.get<MenuRecord[]>({ url: '/system/menu/list' })
                    : accountState.permissionInfo?.menus ?? []
            failureKey = 'app.navigationRoutesFailed'
            const menus = appendRuntimeResourceMenus(
                markDeprecatedSystemMenus(baseMenus),
                runtimeResources,
            )
            installMenuRoutes(menus)
            applyMenuAccess(menus, availablePagePaths)
            // 先等首帧导航落定，再按「用户真正打开的那个地址」重解析。
            //
            // 会话壳可能在首次导航完成前就触发装配，此时 `currentRoute` 还是初始的
            // `/`（`name === undefined`）。直接拿它 replace 会把正在进行的深层地址导航
            // 以 `NAVIGATION_ABORTED` 中止，随后入口门把用户送去首页 ——
            // 表现就是「刚进 app 打开 #/iot/device 却被弹回 #/home」，且只在首屏慢
            // （弱网、手机、兜底页 chunk 加载慢）时出现。
            await router.isReady()
            const current = router.currentRoute.value
            // 只在「当前地址的解析确实过期」时才 replace —— 判据与反例见
            // `route-refresh.mjs` 顶部注释，一句话：同步判据必须是**路由记录同一性**，
            // 不能只看 `name` / `matched.length`。
            //
            // 无条件 `replace(current.fullPath)` 是一个空导航：同址时 vue-router
            // 先覆盖 `pendingLocation` 再判 duplicated，于是同一刻正在进行的那次导航
            // 被 cancel。登录成功后的回跳正是这样丢的（接口 200、会话已写入，
            // 页面却停在登录页不动，控制台没有报错）。
            if (needsRouteRefresh(current, router.resolve(current.fullPath))) {
                await router.replace(current.fullPath)
            }
            navigation.value = buildNavigation(menus, availablePagePaths)
            navigationError.value = ''
        } catch (error) {
            // 装配失败：菜单为空。此时「没有匹配路由」是取数失败，不是页面不存在 ——
            // 兜底路由必须显示错误态，不能把后端 502/断网渲染成 404。
            installMenuRoutes([])
            applyMenuAccess([], [])
            navigation.value = []
            const failure = error as { status?: number; code?: number | string } | null
            const code = failure?.status ?? failure?.code
            const detail = typeof code === 'number' || (typeof code === 'string' && /^\d+$/.test(code))
                ? ` (${code})` : ''
            navigationError.value = t(failureKey) + detail
            console.error(navigationError.value, error instanceof Error ? error.message : '')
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
