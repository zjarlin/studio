/**
 * 平台点位 → `PlcTag` 的**薄适配**（真正的换算在 `@zjarlin/plc4x-ts`）。
 *
 * 换算规则（PLC4X 地址语法、一基/零基、位打包、数据类型别名、字节序记法）全部住在
 * 库的 `shared/plc4x-address.ts`：那些规则只由协议知识决定，与租户、设备、采集计划无关，
 * 留在业务包里会让每个采集入口都得复制一份，而副本漂移的症状是「同一个地址在两条
 * 链路上读出来不是一个值」——没有任何报错。
 *
 * 本文件只保留**业务**那一半：平台点位的身份规则（`read:<key>` / `write:<key>`）
 * 与「读写地址可能不同」这件事。身份是业务事实，不是协议事实。
 */
import {
  PlcError,
  convertPlc4xAddress,
  plc4xPointTag,
  type ConvertedPlcPoint,
  type PlcAddressDirection,
} from '@zjarlin/plc4x-ts/shared'
import type { PropertyConfiguration } from '../../shared/assembly.ts'

/**
 * 旧入口的地址错误类型，保留给既有的 `catch` 与类型注解。
 *
 * 实际抛错已由库统一成 `PlcError('INVALID_ADDRESS')`（那才是跨包唯一的错误类型）；
 * 这里只做一层兼容别名，**不要**再在业务侧 `new` 它 —— 否则同一个语义会有两个
 * `instanceof` 判据，下游只 catch 其中一个就会漏。
 */
export class AddressConversionError extends PlcError {
  constructor(message: string) {
    super({ code: 'INVALID_ADDRESS', message })
    this.name = 'AddressConversionError'
  }
}

/** 地址方向：同一个点位读/写地址可以不同，输入区因此不可写。 */
export type AddressDirection = PlcAddressDirection

/** 换算结果（库类型原样透出，调用方不必再 import 库）。 */
export type ConvertedPoint = ConvertedPlcPoint

/**
 * 平台 PLC4X 地址 → 驱动地址。
 *
 * 协议名会先归一（`s7` / `siemens-s7` → `siemens-s7-200smart`），
 * 旧装配里的地址不需要一次性改库。
 */
export const convertPointAddress = convertPlc4xAddress

/** 该协议是否有地址换算实现（清单只有库那一份）。 */
export { supportsPlc4xPointAddress as supportsPointAddress } from '@zjarlin/plc4x-ts/shared'

/**
 * 平台点位 + 方向 → `PlcTag`。
 *
 * `id` 带方向前缀：读写地址可能不同，同一个连接上两套 tag 不能同名，
 * 否则后注册的会把先注册的覆盖掉（症状是「写入地址改了，读取也跟着变」）。
 */
export function pointToPlcTag(
  point: Pick<PropertyConfiguration, 'key' | 'readAddress' | 'writeAddress'>,
  protocol: string,
  direction: AddressDirection,
): ReturnType<typeof plc4xPointTag> {
  return plc4xPointTag({
    id: `${direction}:${point.key}`,
    address: direction === 'write' ? point.writeAddress : point.readAddress,
    protocol,
    direction,
  })
}
