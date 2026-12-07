// 管理端 axios 实例的唯一实现：认证、租户头与 401 刷新都通过 configureHttp 注入，
// 不再反向依赖某一个应用壳的 store / router / 租户上下文。
import axios, {
    AxiosError,
    AxiosInstance,
    AxiosResponse,
    InternalAxiosRequestConfig
} from 'axios'
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'
import qs from 'qs'
import { isSuccessCode, PLATFORM_SUCCESS_CODE, TENANT_HEADER, VISIT_TENANT_HEADER } from '@zjarlin/platform-http-contract/shared'
import { createConsoleLogger } from '@zjarlin/platform-logger/console'
import { config } from './config'
import errorCode from './errorCode'

/**
 * 请求层的日志出口。
 *
 * 这里的三个点全是**失败分支**（请求被拦截器拒绝、刷新令牌失效、响应报错），
 * 所以档位固定 `warn`：成功请求不进控制台，被用户关掉的调试开关也关不掉这三条。
 * 用 `@zjarlin/platform-logger/console` 而不是裸 `console.log`：字段以对象交给
 * DevTools（可展开），且与后端同一套保留字/`Error` 展开规则。
 */
const logger = createConsoleLogger({ level: 'warn', prefix: 'http' })

export interface HttpAuthHost {
    getAccessToken: () => string | undefined
    getRefreshToken: () => string | undefined
    setToken: (token: any) => void
    removeToken: () => void
    getTenantId: () => string | number | undefined
    getVisitTenantId?: () => string | number | undefined
}

export interface HttpHost {
    auth: HttpAuthHost
    /** 文案；不注入时直接返回 key。 */
    translate?: (key: string) => string
    /** 登录失效并确认重登后调用，宿主在这里清路由与用户缓存。 */
    onSignOut?: () => void
    tenantEnabled?: boolean
}

let host: HttpHost | undefined

/** 宿主启动时调用一次；必须在发出第一个请求之前完成。 */
export function configureHttp(next: HttpHost): void {
    host = next
}

function translate(key: string): string {
    return host?.translate?.(key) ?? key
}

export const isRelogin = { show: false }

// 需要忽略的提示。忽略后，自动 Promise.reject('error')
const ignoreMsgs = ['无效的刷新令牌', '刷新令牌已过期']
let requestList: Array<() => void> = []
let isRefreshToken = false
const whiteList: string[] = ['/login', '/refresh-token']

const service: AxiosInstance = axios.create({
    baseURL: config.base_url,
    timeout: config.request_timeout,
    withCredentials: false,
    paramsSerializer: (params) => qs.stringify(params, { allowDots: true })
})

service.interceptors.request.use(
    (request: InternalAxiosRequestConfig) => {
        const auth = host?.auth
        let isToken = (request.headers || {}).isToken === false
        whiteList.some((value) => {
            if (request.url && request.url.indexOf(value) > -1) {
                return (isToken = false)
            }
        })
        const accessToken = auth?.getAccessToken()
        if (accessToken && !isToken) {
            request.headers.Authorization = 'Bearer ' + accessToken
        }
        if (host?.tenantEnabled) {
            const tenantId = auth?.getTenantId()
            if (tenantId) request.headers[TENANT_HEADER] = String(tenantId)
            const visitTenantId = auth?.getVisitTenantId?.()
            if (request.headers.Authorization && visitTenantId) {
                request.headers[VISIT_TENANT_HEADER] = String(visitTenantId)
            }
        }
        const method = request.method?.toUpperCase()
        if (method === 'GET') {
            request.headers['Cache-Control'] = 'no-cache'
            request.headers['Pragma'] = 'no-cache'
        } else if (method === 'POST') {
            const contentType =
                request.headers['Content-Type'] || request.headers['content-type']
            if (contentType === 'application/x-www-form-urlencoded') {
                if (request.data && typeof request.data !== 'string') {
                    request.data = qs.stringify(request.data)
                }
            }
        }
        return request
    },
    (error: AxiosError) => {
        // 请求在发出前被拦截器拒绝：保留 `AxiosError` 的 name / message / stack，
        // 而不是 `console.log(error)` 打出的一棵需要手点开的树。
        logger.warn('请求被拦截器拒绝', { url: error.config?.url, error })
        return Promise.reject(error)
    }
)

service.interceptors.response.use(
    async (response: AxiosResponse<any>) => {
        let { data } = response
        const requestConfig = response.config
        if (!data) {
            throw new Error()
        }
        if (
            response.request.responseType === 'blob' ||
            response.request.responseType === 'arraybuffer'
        ) {
            if (response.data.type !== 'application/json') {
                return response.data
            }
            data = await new Response(response.data).json()
        }
        // 成功码只有平台那一处定义（`PLATFORM_SUCCESS_CODE = 0`）。这里原先写死的是
        // `config.result_code = 200` —— 那是从另一个后端抄来的值，会让**每一个**成功
        // 响应都被判成业务错误（请求 200、body 里有 data，却弹「系统未知错误」）。
        // 少一个 `code` 字段时也落在成功码上：旧网关有若干端点回的是裸 data。
        // 归一成数字再判：旧 JVM 网关有把 `code` 序列化成字符串的路径
        // （`"401"` / `"1002002000"`），而下面所有分支都是 `=== 401` 这种数字比较。
        // 不做这一步时，字符串形态的 401 会漏掉无感刷新、直接弹错误提示。
        const code = Number(data.code ?? PLATFORM_SUCCESS_CODE)
        const msg = data.msg || errorCode[code] || errorCode.default
        if (ignoreMsgs.indexOf(msg) !== -1) {
            return Promise.reject(msg)
        } else if (code === 401) {
            if (!isRefreshToken) {
                isRefreshToken = true
                if (!host?.auth.getRefreshToken()) {
                    return handleAuthorized()
                }
                try {
                    const refreshed = await refreshToken()
                    host?.auth.setToken((await refreshed).data.data)
                    requestConfig.headers!.Authorization = 'Bearer ' + host?.auth.getAccessToken()
                    requestList.forEach((callback) => callback())
                    requestList = []
                    return service(requestConfig)
                } catch {
                    requestList.forEach((callback) => callback())
                    return handleAuthorized()
                } finally {
                    requestList = []
                    isRefreshToken = false
                }
            }
            return new Promise((resolve) => {
                requestList.push(() => {
                    requestConfig.headers!.Authorization = 'Bearer ' + host?.auth.getAccessToken()
                    resolve(service(requestConfig))
                })
            })
        } else if (code === 500) {
            ElMessage.error(translate('sys.api.errMsg500'))
            return Promise.reject(new Error(msg))
        } else if (code === 901) {
            ElMessage.error({
                offset: 300,
                dangerouslyUseHTMLString: true,
                message:
                    '<div>' +
                    translate('sys.api.errMsg901') +
                    '</div>' +
                    '<div> &nbsp; </div>' +
                    '<div>参考 https://doc.iocoder.cn/ 教程</div>' +
                    '<div> &nbsp; </div>' +
                    '<div>5 分钟搭建本地环境</div>'
            })
            return Promise.reject(new Error(msg))
        } else if (!isSuccessCode(code)) {
            if (msg === '无效的刷新令牌') {
                logger.warn('刷新令牌无效，转登录', { code })
                return handleAuthorized()
            }
            ElNotification.error({ title: msg })
            return Promise.reject(new Error(msg))
        }
        return data
    },
    (error: AxiosError) => {
        if (axios.isCancel(error)) {
            return Promise.reject(error)
        }
        // `axios.isCancel()` 把 `error` 收窄成 `never`（`AxiosError` 与 `Cancel` 不相交），
        // 之后的属性访问必须有明确类型，否则 TS2339「Property 'config' does not exist on type 'never'」。
        const failure = error as AxiosError
        logger.error('请求失败', {
            url: failure.config?.url,
            status: failure.response?.status,
            error
        })
        let message: string = String((error as Error)?.message ?? '')
        if (message === 'Network Error') {
            message = translate('sys.api.errorMessage')
        } else if (message.includes('timeout')) {
            message = translate('sys.api.apiTimeoutMessage')
        } else if (message.includes('Request failed with status code')) {
            message = translate('sys.api.apiRequestFailed') + message.slice(-3)
        }
        ElMessage.error(message)
        return Promise.reject(error)
    }
)

async function refreshToken() {
    const tenantId = host?.auth.getTenantId()
    if (tenantId) axios.defaults.headers.common[TENANT_HEADER] = tenantId
    return axios.post(
        config.base_url + '/system/auth/refresh-token?refreshToken=' + host?.auth.getRefreshToken()
    )
}

function handleAuthorized() {
    if (!isRelogin.show) {
        if (window.location.href.includes('login')) {
            return Promise.reject(translate('sys.api.timeoutMessage'))
        }
        isRelogin.show = true
        ElMessageBox.confirm(translate('sys.api.timeoutMessage'), translate('common.confirmTitle'), {
            showCancelButton: false,
            closeOnClickModal: false,
            showClose: false,
            closeOnPressEscape: false,
            confirmButtonText: translate('login.relogin'),
            type: 'warning'
        }).then(() => {
            host?.onSignOut?.()
            host?.auth.removeToken()
            isRelogin.show = false
            window.location.href = window.location.href
        })
    }
    return Promise.reject(translate('sys.api.timeoutMessage'))
}

export { service }
