/**
 * 操作指令 worker：`PENDING` → `RUNNING` → `SUCCEEDED|TIMED_OUT|FAILED`。
 *
 * 这是 Kotlin `DeviceExecutions.write()/invoke()` 的 TS 落地：装配视图里取点位，
 * 经过 `driver-mapping` + `address-converter` 生成 plc4x-ts 点表，再真的调用
 * `PlcConnection.write()`。订阅型协议（MQTT）点位配了 `parameters.ackAddress` 时
 * 等设备上送回执，超时落 TIMED_OUT；没有可用实现时落 FAILED 并写明原因，
 * 不把「没执行」伪装成成功。
 */
import type { PlcScalar } from '@zjarlin/plc4x-ts/shared'
import type { ActionBinding, AssemblyView, PropertyConfiguration } from '../../shared/index.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { pointToPlcTag } from './address-converter.ts'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import { resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { PlcRuntime } from './plc-runtime.ts'
import { RuntimeTelemetryStore, type ClaimedOperation } from './telemetry-store.ts'

export interface OperationWorkerOptions {
  readonly batchSize?: number
  readonly pollIntervalMs?: number
}

interface StepResult {
  readonly state: string
  readonly error?: string
}

const DEFAULT_BATCH = 16

export class OperationWorker {
  constructor(
    private readonly views: AssemblyViewService,
    private readonly store: RuntimeTelemetryStore,
    private readonly plc: PlcRuntime,
    private readonly devices: DeviceClientRuntime,
    private readonly options: OperationWorkerOptions = {},
  ) {}

  /** 一轮领单与执行；返回本轮领取的指令数。 */
  async tick(): Promise<number> {
    const claimed = await this.store.claimOperations(this.options.batchSize ?? DEFAULT_BATCH)
    for (const operation of claimed) await this.execute(operation)
    return claimed.length
  }

  get pollIntervalMs(): number {
    return this.options.pollIntervalMs ?? 500
  }

  private async execute(operation: ClaimedOperation): Promise<void> {
    try {
      const view = await this.views.view('device', operation.deviceId, operation.tenantId)
      if (view.revision !== operation.revision) throw new Error('装配已修改，请重试')
      const input = record(operation.input)
      const key = text(input.key) || operation.key
      if (operation.kind === 'WRITE') {
        const value = await this.writePoint(view, key, input.value)
        await this.store.completeOperation(operation.id, value.state, value)
        return
      }
      if (operation.kind === 'INVOKE') {
        const result = await this.invoke(view, key, input)
        await this.store.completeOperation(operation.id, result.state, result)
        return
      }
      throw new Error(`不支持的操作类型：${operation.kind}`)
    } catch (error) {
      await this.store.completeOperation(operation.id, 'FAILED', {
        state: 'FAILED',
        error: errorMessage(error),
      })
    }
  }

  private async invoke(view: AssemblyView, key: string, input: Record<string, unknown>): Promise<{
    readonly state: string
    readonly steps: readonly StepResult[]
    readonly outputs?: readonly unknown[]
  }> {
    const action = view.configuration.actions.find((item) => item.key === key)
    if (action === undefined) throw new Error(`动作不存在或未绑定：${key}`)
    if (action.methodAddress) {
      // 原生方法调用：OPC UA Call Service（其它协议不支持时 devices.invoke 会明确抛错）。
      const result = await this.invokeMethod(view, action, input)
      return { state: result.state, steps: [{ state: result.state }], outputs: result.outputs }
    }
    const steps: StepResult[] = []
    const outputs: unknown[] = []
    for (const step of action.steps) {
      if (step.kind === 'WRITE') {
        const propertyKey = text(step.propertyKey)
        if (propertyKey === '') throw new Error('WRITE 步骤缺少 propertyKey')
        const value = step.inputKey === undefined || step.inputKey === null
          ? step.value
          : input[step.inputKey]
        if (value === undefined || value === null) throw new Error(`WRITE 步骤缺少写入值：${propertyKey}`)
        const result = await this.writePoint(view, propertyKey, value)
        steps.push(result)
        outputs.push(value)
        if (result.state !== 'SUCCEEDED') return { state: result.state, steps }
        continue
      }
      if (step.kind === 'DELAY') {
        await sleep(Math.max(0, step.delayMillis ?? 0))
        steps.push({ state: 'SUCCEEDED' })
        continue
      }
      if (step.kind === 'WAIT') {
        const propertyKey = text(step.propertyKey)
        if (propertyKey === '') throw new Error('WAIT 步骤缺少 propertyKey')
        const expected = step.inputKey === undefined || step.inputKey === null
          ? step.value
          : input[step.inputKey]
        const deadline = Date.now() + Math.max(0, step.timeoutMillis ?? 0)
        let received = false
        while (Date.now() < deadline) {
          const sample = await this.readPoint(view, propertyKey)
          if (sample.quality === 'OK' && equivalent(sample.value, expected)) {
            received = true
            break
          }
          await sleep(100)
        }
        steps.push(received ? { state: 'SUCCEEDED' } : { state: 'TIMED_OUT', error: '等待反馈超时' })
        if (!received) return { state: 'TIMED_OUT', steps }
        continue
      }
      throw new Error(`未知的动作步骤类型：${String(step.kind)}`)
    }
    return { state: 'SUCCEEDED', steps, outputs }
  }

  /**
   * 原生方法调用：从动作的 connectionId 取现场连接，按 argumentKeys 顺序把输入对象
   * 映射成参数数组，交给 DeviceClientRuntime.invoke()。不支持的协议会明确抛错落到 FAILED，
   * 不把「没执行」伪装成成功。
   */
  private async invokeMethod(
    view: AssemblyView,
    action: ActionBinding,
    input: Record<string, unknown>,
  ): Promise<{ readonly state: string; readonly outputs: readonly unknown[] }> {
    if (action.connectionId === undefined || action.connectionId === '') {
      throw new Error(`原生动作 ${action.key} 未绑定现场连接`)
    }
    const connection = view.configuration.connections.find((item) => item.id === action.connectionId)
    if (connection === undefined) throw new Error(`原生动作 ${action.key} 的现场连接不存在`)
    const objectAddress = text(action.objectAddress)
    const methodAddress = text(action.methodAddress)
    if (objectAddress === '' || methodAddress === '') {
      throw new Error(`原生动作 ${action.key} 缺少 objectAddress 或 methodAddress`)
    }
    const argumentsList = action.argumentKeys.map((argKey) => {
      if (!Object.prototype.hasOwnProperty.call(input, argKey)) {
        throw new Error(`原生动作 ${action.key} 缺少参数 ${argKey}`)
      }
      return input[argKey]
    })
    const result = await this.devices.invoke(connection, { objectAddress, methodAddress, arguments: argumentsList })
    if (result.quality !== 'OK') return { state: result.quality, outputs: result.outputs }
    return { state: 'SUCCEEDED', outputs: result.outputs }
  }

  private async writePoint(view: AssemblyView, key: string, inputValue: unknown): Promise<StepResult> {
    const point = view.configuration.properties.find((item) => item.key === key && Boolean(item.writeAddress))
    if (point === undefined) throw new Error(`属性 ${key} 不存在或不可写`)
    const connection = this.connectionOf(view, point)
    const raw = rawValue(inputValue, point)
    if (this.devices.supports(connection)) {
      const ackAddress = ackAddressOf(point.parameters)
      if (ackAddress !== undefined) {
        // 配了回执地址才等设备上送确认；超时只落终态，不自动重试控制现场。
        const result = await this.devices.writeAndWait(
          connection,
          String(point.writeAddress),
          raw,
          { ackAddress },
        )
        return result.quality === 'OK'
          ? { state: 'SUCCEEDED' }
          : { state: 'TIMED_OUT', error: result.error ?? '等待设备回执超时' }
      }
      // 未配回执时只能是「Broker 收到」的成功；显式记 warn 便于排查误判。
      console.warn(`[iot-worker] 点位 ${point.key} 未配置回执主题，发布成功即按成功处理`)
      await this.devices.write(connection, String(point.writeAddress), raw)
      return { state: 'SUCCEEDED' }
    }
    const driver = resolvePlcDriver(connection.driverId, connection.protocolCode)
    const tag = pointToPlcTag(point, driver.protocol, 'write')
    await this.plc.ensure(connection, [tag])
    const sample = await this.plc.write(connection, tag.id, raw)
    if (sample.quality !== 'good') {
      return {
        state: 'FAILED',
        error: sample.error === undefined ? `设备返回 ${sample.quality}` : `${sample.error.code}: ${sample.error.message}`,
      }
    }
    return { state: 'SUCCEEDED' }
  }

  private async readPoint(view: AssemblyView, key: string): Promise<{ readonly quality: string; readonly value: unknown }> {
    const point = view.configuration.properties.find((item) => item.key === key && Boolean(item.readAddress))
    if (point === undefined) throw new Error(`属性 ${key} 不存在或不可读`)
    const connection = this.connectionOf(view, point)
    if (this.devices.supports(connection)) {
      const reading = await this.devices.read(connection, String(point.readAddress))
      return {
        quality: reading.quality,
        value: reading.quality === 'OK' && typeof reading.value === 'number'
          ? scaledValue(reading.value, point)
          : reading.value,
      }
    }
    const driver = resolvePlcDriver(connection.driverId, connection.protocolCode)
    const tag = pointToPlcTag(point, driver.protocol, 'read')
    await this.plc.ensure(connection, [tag])
    const sample = await this.plc.read(connection, tag.id)
    return {
      quality: sample.quality === 'good' ? 'OK' : sample.quality,
      value: sample.quality === 'good' ? scaledValue(sample.value, point) : null,
    }
  }

  private connectionOf(view: AssemblyView, point: PropertyConfiguration) {
    const connection = view.configuration.connections.find((item) => item.id === point.connectionId)
    if (connection === undefined) throw new Error(`点位 ${point.key} 的现场连接不存在`)
    return connection
  }
}

/** 平台换算：`value = q*raw² + scale*raw + offset`；写侧只支持线性逆运算。 */
function scaledValue(raw: unknown, point: PropertyConfiguration): unknown {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return raw
  const q = Number(point.quadratic ?? 0)
  const scale = Number(point.scale ?? 1)
  const offset = Number(point.offset ?? 0)
  if (q === 0 && scale === 1 && offset === 0) return raw
  const value = q * raw * raw + scale * raw + offset
  return Number.isFinite(value) ? value : raw
}

/** 严格读取点位自定义参数里的回执主题：非字符串/超长直接抛错，不让 any 漏进协议层。 */
function ackAddressOf(parameters: PropertyConfiguration['parameters']): string | undefined {
  const raw = parameters?.ackAddress
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') throw new Error(`点位回执地址 ackAddress 必须是字符串：${String(raw)}`)
  const value = raw.trim()
  if (value === '') return undefined
  if (value.length > 512) throw new Error('点位回执地址 ackAddress 不能超过 512 字符')
  return value
}

function rawValue(value: unknown, point: PropertyConfiguration): PlcScalar {
  if (typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`写入值必须是数字、布尔或字符串：${String(value)}`)
  }
  const q = Number(point.quadratic ?? 0)
  const scale = Number(point.scale ?? 1)
  const offset = Number(point.offset ?? 0)
  if (q !== 0) throw new Error('带二次项补偿的点位暂不支持写入')
  if (scale === 0) throw new Error('点位倍率不能为零')
  const raw = (value - offset) / scale
  if (!Number.isFinite(raw)) throw new Error('逆换算结果不是有限数值')
  return raw
}

function equivalent(left: unknown, right: unknown): boolean {
  if (typeof left === 'number' && typeof right === 'number') return left === right
  return left === right || String(left) === String(right)
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function sleep(millis: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, millis))
}
