import type { Context } from "@deepseek-ai/cordis"
import { ACQUISITION, IOT_DEVICE_SERVICE, type AcquisitionService, type IotDeviceService } from "../shared/index.ts"

declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    [ACQUISITION]: AcquisitionService
    [IOT_DEVICE_SERVICE]: IotDeviceService
  }
}

/** 把宿主自己的采集实现注册到当前 Cordis 作用域。 */
export function acquisitionProvider(ctx: Context, service: AcquisitionService): void {
  ctx.provide(ACQUISITION, service)
}

/** 把宿主提供的产品与设备服务注册到当前 Cordis 作用域。 */
export function iotDeviceProvider(ctx: Context, service: IotDeviceService): void {
  ctx.provide(IOT_DEVICE_SERVICE, service)
}
