/**
 * `POST /iot/driver/health-check`：驱动能力存在性检查。
 *
 * 冻结 Kotlin `DriverCatalog.health()` 先用 `requireBinding(capabilityKey)` 确认
 * 能力已注册。仓库里没有带 `enabled = true` 的 `DriverHealthContributorSpi`，
 * 因此默认部署总会返回 `AVAILABLE` 与「驱动能力已注册，未配置外部健康检查」。
 *
 * 本轮按这份可验证的默认行为实现：不建立网络连接，也不伪造某种外部健康检查。
 * `config` 只要求键存在；它是否对象、是否非法都不参与判断，与 Kotlin 只做
 * `call.receive<DriverHealthCheckRequest>()` 后再调用 `requireBinding()` 一致。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { NumberSources } from '@zjarlin/json-kit/shared'
import { listCapabilities } from './catalog.ts'
import { driverBodyShapeError, driverPropertyTextOf } from './config-validation.ts'

/** 默认部署下的健康检查结果；与 Kotlin `DriverHealth` 数据类同形。 */
export interface DriverHealthCheckResult {
  readonly status: 'AVAILABLE'
  readonly message: string
  readonly details: Readonly<Record<string, string>>
}

/** `DriverCatalog.health()` 在没有外部健康检查贡献者时的固定结论。 */
const AVAILABLE_WITHOUT_CONTRIBUTOR: DriverHealthCheckResult = {
  status: 'AVAILABLE',
  message: '驱动能力已注册，未配置外部健康检查',
  details: {},
}

/**
 * 解析并执行健康检查。
 *
 * 能力键按 Kotlin `String` 字段解析：数字与布尔取 token 原文，对象与数组是
 * 请求体形状 400。这里**不 trim**，因为实测 `" MODBUS_TCP "` 会按原文进入
 * `requireBinding()` 并回「能力不存在」；把它静默去掉空格会把坏配置当成可用。
 */
export function checkDriverHealth(
  body: Readonly<Record<string, unknown>>,
  sources: NumberSources | null = null,
): DriverHealthCheckResult {
  const capabilityKey = capabilityKeyOf(body, sources)
  if (!listCapabilities().some((capability) => capability.capabilityKey === capabilityKey)) {
    throw platformError('validation', `专有编解码能力不存在: ${capabilityKey}`)
  }
  return AVAILABLE_WITHOUT_CONTRIBUTOR
}

function capabilityKeyOf(body: Readonly<Record<string, unknown>>, sources: NumberSources | null): string {
  if (!Object.prototype.hasOwnProperty.call(body, 'config')) throw driverBodyShapeError()
  const value = body['capabilityKey']
  if (value === null || value === undefined) throw driverBodyShapeError()
  const text = driverPropertyTextOf(body, 'capabilityKey', sources)
  if (text === null) throw driverBodyShapeError()
  return text
}
