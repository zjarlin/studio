import type { HtmlRouteNavigator } from '@studio/common/components/canvas-kernel/frontend/core/html-router-bridge'
import { computed, getCurrentInstance, getCurrentScope, onScopeDispose } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'
import { normalizeSourceRouteSnapshot } from './source-route.mjs'

/** 只公开可导航的路由名称与模式，旧 router 记录里的组件、守卫和 meta 全部丢弃。 */
function hostRouteNames(router: Router): Record<string, string> {
    const names = new Map<string, string>()
    for (const record of router.getRoutes()) {
        if (typeof record.name !== 'string' || names.has(record.name)) continue
        names.set(record.name, record.path)
    }
    return Object.fromEntries(names)
}

function sourceRouteSnapshot(router: Router) {
    const route = router.currentRoute.value
    if (!route || !route.matched.length) return { snapshot: null, error: '宿主路由尚未匹配' }
    try {
        const snapshot = normalizeSourceRouteSnapshot({
            version: 1,
            name: typeof route.name === 'string' ? route.name : null,
            path: route.path,
            fullPath: route.fullPath,
            hash: route.hash,
            params: route.params,
            query: route.query,
            routeNames: hostRouteNames(router)
        })
        return { snapshot, error: '' }
    } catch (cause) {
        return { snapshot: null, error: '宿主路由不可用：' + (cause instanceof Error ? cause.message : String(cause)) }
    }
}

/** 读取宿主 app.use(router) 注册的实例，避免跨包副本生成的注入键不一致。 */
function currentHostRouter(): Router | undefined {
    const instance = getCurrentInstance()
    const router = instance?.appContext.config.globalProperties.$router
    return router && typeof router.push === 'function' ? router as Router : undefined
}

function abortRace(signal: AbortSignal): { promise: Promise<never>; dispose(): void } {
    let rejectAbort: (() => void) | undefined
    const promise = new Promise<never>((_resolve, reject) => {
        rejectAbort = () => reject(signal.reason ?? new Error('图元导航已取消'))
        signal.addEventListener('abort', rejectAbort, { once: true })
    })
    return {
        promise,
        dispose() {
            if (rejectAbort) signal.removeEventListener('abort', rejectAbort)
        }
    }
}

/** 使用宿主已安装的真实路由器；独立画布未注入时只报告不可用。 */
export function useSourceRouteSnapshot() {
    const router = currentHostRouter()
    return computed(() => router ? sourceRouteSnapshot(router) : { snapshot: null, error: '宿主路由未注入' })
}

function confirmationTarget(route: RouteLocationNormalized) {
    return {
        name: typeof route.name === 'string' ? route.name : null,
        path: route.path,
        fullPath: route.fullPath,
        hash: route.hash,
        params: { ...route.params },
        query: { ...route.query }
    }
}

/** 图元导航始终由宿主 Router 匹配并执行，沙箱拿不到守卫、组件或认证上下文。 */
export function useSourceRouteHost(options: {
    /** 宿主主动导航时，在 URL 提交前询问画布内已就绪的图元。 */
    confirm?: (to: unknown) => boolean | Promise<boolean>
} = {}): HtmlRouteNavigator | undefined {
    const router = currentHostRouter()
    if (!router) return undefined
    if (options.confirm) {
        const remove = router.beforeEach(async (to) => {
            try {
                return (await options.confirm!(confirmationTarget(to))) !== false
            } catch {
                return false
            }
        })
        if (getCurrentScope()) onScopeDispose(remove)
    }
    return async (navigation, signal) => {
        signal.throwIfAborted()
        let target
        try {
            target = router.resolve(navigation.to as Parameters<Router['resolve']>[0])
        } catch (cause) {
            return { accepted: false, error: cause instanceof Error ? cause.message : '宿主路由目标无效' }
        }
        if (!target.matched.length) return { accepted: false, error: '宿主路由未匹配：' + target.fullPath }
        signal.throwIfAborted()

        try {
            const pending = navigation.method === 'push'
                ? router.push(navigation.to as Parameters<Router['push']>[0])
                : router.replace(navigation.to as Parameters<Router['replace']>[0])
            const race = abortRace(signal)
            let failure
            try {
                failure = await Promise.race([pending, race.promise])
            } finally {
                race.dispose()
            }
            signal.throwIfAborted()
            if (failure) {
                return { accepted: false, error: failure.toString() }
            }
            const result = sourceRouteSnapshot(router)
            if (!result.snapshot) return { accepted: false, error: result.error }
            return { accepted: true, route: result.snapshot }
        } catch (cause) {
            if (signal.aborted) throw signal.reason ?? new Error('图元导航已取消')
            return { accepted: false, error: cause instanceof Error ? cause.message : '宿主路由导航失败' }
        }
    }
}
