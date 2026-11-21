import { Context } from '@deepseek-ai/cordis'
import { ACQUISITION, type AcquisitionService, type PlcSample } from '@zjarlin/iot-device-ui/shared'
import { acquisitionProvider } from '@zjarlin/iot-device-ui/backend/provider'
import { localAcquisition } from '@zjarlin/iot-device-ui/backend/local'
import { grpcAcquisition } from '@zjarlin/iot-device-ui/backend/remote'

const ctx = new Context()
ctx.plugin(localAcquisition, { devices: {} })
declare const service: AcquisitionService
const sample: Promise<PlcSample> = service.readPoint({ deviceId: 'demo', tagId: 'level' })
ctx.plugin(grpcAcquisition, { call: () => sample, decode: () => sample })
ctx.plugin(acquisitionProvider, { readPoint: async () => sample })
// @ts-expect-error 点位标识不能误传数字；同时防止发布后的类型退化为 any。
ctx.get(ACQUISITION)?.readPoint({ deviceId: 'demo', tagId: 1 })
