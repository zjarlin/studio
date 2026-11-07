// 兼容宿主 axios 包装器的默认导入形态：包内统一写 `import request from '../host/request'`，
// 实际请求由宿主在 createCanvasModule({ request }) 时注入。
import { canvasRequest } from '../api/http'

const request = {
  get: <T = unknown>(option: Parameters<ReturnType<typeof canvasRequest>['get']>[0]) =>
    canvasRequest().get<T>(option),
  post: <T = unknown>(option: Parameters<ReturnType<typeof canvasRequest>['post']>[0]) =>
    canvasRequest().post<T>(option),
  put: <T = unknown>(option: Parameters<ReturnType<typeof canvasRequest>['put']>[0]) =>
    canvasRequest().put<T>(option),
  delete: <T = unknown>(option: Parameters<ReturnType<typeof canvasRequest>['delete']>[0]) =>
    canvasRequest().delete<T>(option)
}

export default request
