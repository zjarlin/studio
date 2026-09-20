/* eslint-disable @typescript-eslint/no-explicit-any */
// 兼容被直接提取的上游请求方法；调用方可显式提供返回类型。
import { ElMessage } from 'element-plus'
import { appConfig } from '@/config'
import { createDemoTransport } from '@/features/system-demo/model.mjs'
import { createRequestClient, type RequestOptions } from './transport.mjs'

export const SESSION_STORAGE_KEY = `${appConfig.appId}:session`

const client = createRequestClient({
  mode: appConfig.dataMode,
  apiBase: appConfig.apiBase,
  session: () => {
    const saved = localStorage.getItem(SESSION_STORAGE_KEY)
    return saved ? JSON.parse(saved) : {}
  },
  demo: createDemoTransport({
    storage: localStorage,
    storageKey: `${appConfig.appId}:system-demo:v1`
  })
})

const invoke = async <T>(method: keyof typeof client, options: RequestOptions): Promise<T> => {
  try {
    return (await client[method](options)) as T
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '请求失败，请重试。')
    throw error
  }
}

const request = {
  get: <T = any>(options: RequestOptions) => invoke<T>('get', options),
  post: <T = any>(options: RequestOptions) => invoke<T>('post', options),
  put: <T = any>(options: RequestOptions) => invoke<T>('put', options),
  delete: <T = any>(options: RequestOptions) => invoke<T>('delete', options),
  download: (options: RequestOptions) => invoke<Blob>('download', options),
  upload: <T = any>(options: RequestOptions) => invoke<T>('upload', options)
}

export default request
