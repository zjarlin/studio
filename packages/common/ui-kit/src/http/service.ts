// 管理端 axios 实例的唯一实现：认证、租户、项目头与 401 刷新都通过 configureHttp 注入，
// 不再反向依赖某一个应用壳的 store / router / 项目上下文。
import axios, {
  AxiosError,
  AxiosInstance,
  AxiosResponse,
  InternalAxiosRequestConfig
} from 'axios'
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'
import qs from 'qs'
import { config } from './config'
import errorCode from './errorCode'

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
  /** 当前业务项目；仅对 /iot/* 请求附加 project-id。 */
  getProjectId?: () => string | undefined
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
      if (tenantId) request.headers['tenant-id'] = String(tenantId)
      const visitTenantId = auth?.getVisitTenantId?.()
      if (request.headers.Authorization && visitTenantId) {
        request.headers['visit-tenant-id'] = String(visitTenantId)
      }
    }
    const projectId = host?.getProjectId?.()
    if (projectId && request.url?.startsWith('/iot/')) {
      request.headers['project-id'] = projectId
      if (/^\/iot\/(device|product)\/(page|list|simple-list|list-simple)$/.test(request.url)) {
        request.params = { ...request.params, projectId }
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
    console.log(error)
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
    const code = data.code || config.result_code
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
    } else if (code !== 200) {
      if (msg === '无效的刷新令牌') {
        console.log(msg)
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
    console.log('err' + error)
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
  if (tenantId) axios.defaults.headers.common['tenant-id'] = tenantId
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
