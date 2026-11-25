import type { Context } from "@deepseek-ai/cordis"
import type { RequestClient } from "@zjarlin/ui-kit/shared/http"
import { HttpIotDeviceService } from "./http-service.ts"
import {
  ACQUISITION,
  IOT_DEVICE_SERVICE,
  type AcquisitionService,
  type IotDeviceService,
  type PlcSample,
  type PointRef,
} from "../shared/index.ts"

/** 用宿主绑定的请求客户端实现产品、设备与分类接口。 */
export function createHttpIotDeviceService(request: RequestClient): IotDeviceService {
  return new HttpIotDeviceService(request)
}

export interface HttpIotDeviceConfig {
  /** 宿主绑定的请求客户端；与 `@inject(HOST_REQUEST_CLIENT)` 拿到的是同一份实例。 */
  readonly request: RequestClient
}

/** 把 HTTP 适配器注册到当前 Cordis 作用域，供宿主转交给 Vue 注入。 */
export function httpIotDevice(ctx: Context, config: HttpIotDeviceConfig): void {
  ctx.provide(IOT_DEVICE_SERVICE, createHttpIotDeviceService(config.request))
}

export interface HttpAcquisitionConfig {
  endpoint: string | URL
  decode: (body: unknown) => PlcSample
  fetch?: (url: string | URL, init: RequestInit) => Promise<Response>
}

/** HTTP 客户端采集插件；传输、鉴权和 DTO 解码由宿主配置。 */
export async function httpAcquisition(ctx: Context, options: HttpAcquisitionConfig): Promise<void> {
  const request: NonNullable<HttpAcquisitionConfig["fetch"]> =
    options.fetch ?? ((input: string | URL, init: RequestInit) => globalThis.fetch(input, init))
  const service: AcquisitionService = {
    async readPoint(point) {
      const response = await request(options.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(point),
      })
      if (!response.ok) throw new Error(`采集请求失败：HTTP ${response.status}`)
      return options.decode(await response.json())
    },
  }
  ctx.provide(ACQUISITION, service)
}

/** gRPC 客户端采集插件；protobuf 客户端和响应解码器由宿主注入。 */
export async function grpcAcquisition(
  ctx: Context,
  config: GrpcAcquisitionConfig,
): Promise<void> {
  const service: AcquisitionService = {
    async readPoint(point) {
      const reply = await config.call(point)
      return config.decode(reply)
    },
  }
  ctx.provide(ACQUISITION, service)
}

export interface GrpcAcquisitionConfig {
  readonly call: (point: PointRef) => Promise<unknown>
  /** 解码器在协议边界保持双变；宿主可以传入自己的 protobuf reply 类型。 */
  readonly decode: { bivarianceHack(reply: unknown): PlcSample }["bivarianceHack"]
}
