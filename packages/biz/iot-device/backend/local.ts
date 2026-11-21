import type { Context } from "@deepseek-ai/cordis"
import { Plc4x, type Plc4xConfig } from "@zjarlin/plc4x-ts"
import type { PlcConnectOptionsInput } from "@zjarlin/plc4x-ts/shared"
import { ACQUISITION, type AcquisitionService, type PlcSample } from "../shared/index.ts"

export interface LocalAcquisitionConfig {
  readonly devices: Readonly<Record<string, Omit<PlcConnectOptionsInput, "name">>>
  readonly plc?: Partial<Plc4xConfig>
}

/** 本地 PLC 采集插件；连接只在首次读取时打开，fiber 卸载时关闭。 */
export async function localAcquisition(ctx: Context, config: LocalAcquisitionConfig): Promise<() => Promise<void>> {
  const scope = ctx.isolate("plc")
  const plcConfig: Plc4xConfig = {
    enabled: config.plc?.enabled ?? [],
    timeoutMs: config.plc?.timeoutMs ?? 3_000,
  }
  const plcFiber = await scope.plugin(Plc4x, plcConfig)
  const plc = scope.get("plc")
  if (!plc) throw new Error("PLC 服务未就绪")
  for (const [name, options] of Object.entries(config.devices)) {
    plc.create({ ...options, name })
  }

  const service: AcquisitionService = {
    async readPoint({ deviceId, tagId }) {
      const connection = plc.get(deviceId)
      if (!connection) throw new Error("未配置该设备的采集连接")
      const tag = connection.tags.get(tagId)
      if (!tag || tag.access === "write") throw new Error("未配置该设备的可读点位")
      return (await connection.read(tagId)) as PlcSample
    },
  }
  ctx.provide(ACQUISITION, service)
  return async () => {
    await plcFiber.dispose()
  }
}
