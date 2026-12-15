// 组态宿主 HTTP 服务的 DI 登记入口。
// 宿主与验收夹具必须先 import 本模块，`@Single` provider 才会进入容器。
export { ScadaHostApiService } from './scadaApi'
export { ScadaPublishedPageService } from '../published-pages/api'
export { ScadaProjectApiService } from '../project-assets/api-polling'
