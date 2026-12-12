/**
 * 设备域调用驱动域能力的宿主端口。
 *
 * `/iot/component/protocols`、装配能力清单与接入预览都属于设备域路由，但它们的
 * 数据与解析规则归驱动域。Controller 通过这个 shared 契约取能力，不直接 import
 * `@zjarlin/iot-driver-ui/backend`。
 */
import type { NumberSources } from '@zjarlin/json-kit/shared'
import type { DriverDescriptor } from './catalog.ts'

/** 预览方向；与驱动后端和接入面板的字段逐字一致。 */
export type DriverPreviewMode = 'decode' | 'encode'

/** 解析后的请求体与同一棵树的数字原文索引。 */
export interface DriverPreviewBody {
  readonly body: Readonly<Record<string, unknown>>
  readonly sources: NumberSources
  /** HTTP 入口提供原文，以保留参数对象中数字样式键的顺序。 */
  readonly rawBody?: string
}

/** 驱动域提供给设备域 Controller 的只读能力。 */
export abstract class DriverHostPort {
  abstract visibleDrivers(): Promise<readonly DriverDescriptor[]>

  abstract readPreviewBody(rawBody: string, contentType: string | null): DriverPreviewBody
}
