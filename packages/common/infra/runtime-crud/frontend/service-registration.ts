/**
 * 登记页取服务的地方 —— 与 `service.ts` 同一个理由（源码图元沙箱只在打包时替换
 * 一个文件），所以两个服务各有一份：合并会让沙箱替换变得含糊。
 */
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { RuntimeRegistrationService } from '../shared/index.ts'

export function useRuntimeRegistrationService(): RuntimeRegistrationService {
  return useService(RuntimeRegistrationService)
}
