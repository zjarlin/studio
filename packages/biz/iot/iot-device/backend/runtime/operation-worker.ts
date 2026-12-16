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
import { readingWithEngineering, removeEngineering } from '@zjarlin/plc4x-ts/shared'
import { jsonTokenText } from '@zjarlin/json-kit/shared'
import type { ActionBinding, AssemblyView, PropertyConfiguration } from '../../shared/assembly.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { readingOfSample } from '@zjarlin/plc4x-ts/shared'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import { PlcRuntime } from './plc-runtime.ts'
import { RuntimeTelemetryStore, type ClaimedOperation } from './telemetry-store.ts'

export interface OperationWorkerOptions {
  readonly batchSize?: number | undefined
  readonly pollIntervalMs?: number | undefined
}

interface StepResult {
  readonly state: string
  readonly error?: string
}

/**
 * 已领取的指令执行失败，且失败终态也没有写回。
 *
 * 记录此刻通常仍是 `RUNNING`。同步调用方必须能看见这条错误，否则只能等到
 * 超时后拿到 `设备写入状态：RUNNING`，既丢失真实原因，也会误以为可以立即重试。
 * 这是执行端口与同步等待之间的内部信号，由 `OperationExecutionService` 转成
 * 平台错误；错误文案保留执行失败的原始原因与回写失败的原因。
 */
export class OperationTerminalWriteError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'OperationTerminalWriteError'
  }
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

  /**
   * 立即领取并执行指定的一条指令，供 Thing 单值请求的同步等待使用。
   *
   * 返回 `false` 表示记录不存在、不属于 `deviceNodeId`，或已不在 PENDING
   * （可能被别的进程先领走了）。调用方会继续等轮询循环回写终态，不会把
   * 「没抢到」误报成失败；协议不支持等执行错误由 `execute()` 自己落 FAILED
   * 并返回 `true`。只有「已经领到单，但连 FAILED 都写不回去」才会抛出
   * {@link OperationTerminalWriteError}，让同步调用方看到原始错误而不是一个
   * 看似仍在执行的 `RUNNING`。
   */
  async executePending(operationId: string, deviceNodeId: string): Promise<boolean> {
    const operation = await this.store.claimOperation(operationId, deviceNodeId)
    if (operation === null) return false
    await this.execute(operation)
    return true
  }

  private async execute(operation: ClaimedOperation): Promise<void> {
    let outcome: { readonly state: string; readonly result: unknown }
    try {
      const view = await this.views.view('device', operation.deviceId, operation.tenantId)
      if (view.revision !== operation.revision) throw new Error('装配已修改，请重试')
      // 历史遗留的 PENDING 可能在装配停用后才被领取；执行前再挡一次，避免停用设备仍被写。
      if (!view.configuration.enabled) throw new Error('设备未启用，操作未下发')
      const input = record(operation.input)
      const key = text(input.key) || operation.key
      if (operation.kind === 'WRITE') {
        const value = await this.writePoint(view, key, input.value)
        outcome = { state: value.state, result: value }
      } else if (operation.kind === 'INVOKE') {
        const result = await this.invoke(view, key, input)
        outcome = { state: result.state, result }
      } else {
        throw new Error(`不支持的操作类型：${operation.kind}`)
      }
    } catch (error) {
      try {
        await this.store.completeOperation(operation.id, 'FAILED', {
          state: 'FAILED',
          error: errorMessage(error),
        }, operation.executionToken)
      } catch (writeError) {
        throw new OperationTerminalWriteError(
          `操作 ${operation.id} 执行失败，且失败终态回写失败：${errorMessage(error)}；回写错误：${errorMessage(writeError)}`,
          { cause: error },
        )
      }
      return
    }

    // 设备动作已经返回后才写终态。若这一步失败，不能再把记录标成 FAILED：
    // 现场可能已经生效，伪装成「没执行」会诱导调用方重复下发控制指令。
    try {
      await this.store.completeOperation(
        operation.id,
        outcome.state,
        outcome.result,
        operation.executionToken,
      )
    } catch (writeError) {
      throw new OperationTerminalWriteError(
        `操作 ${operation.id} 已执行，终态回写失败：执行结果 ${outcome.state}；回写错误：${errorMessage(writeError)}`,
        { cause: writeError },
      )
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
    const tag = this.plc.tagOf(point, connection, 'write')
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
      // 订阅型读数与轮询型共用同一份门控（质量非 OK 置空、OK 才换算），见库的
      // `readingWithEngineering()` —— 不要在这里再写一次三元表达式。
      const converted = readingWithEngineering(reading, point)
      return { quality: converted.quality, value: converted.value }
    }
    const tag = this.plc.tagOf(point, connection, 'read')
    await this.plc.ensure(connection, [tag])
    // 质量码与工程换算走库里的同一份口径（`readingOfSample()`），
    // 不要在这里再写一次 `quality === 'good' ? applyEngineering(...) : null`。
    const sample = readingOfSample(await this.plc.read(connection, tag.id), point)
    return { quality: sample.quality, value: sample.value }
  }

  private connectionOf(view: AssemblyView, point: PropertyConfiguration) {
    const connection = view.configuration.connections.find((item) => item.id === point.connectionId)
    if (connection === undefined) throw new Error(`点位 ${point.key} 的现场连接不存在`)
    return connection
  }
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

/**
 * 写入值 → 设备侧原始值。
 *
 * 布尔/字符串不做工程换算（换算只对数值有定义，见 `applyEngineering()`）；
 * 数值的逆换算只有库那一份（`removeEngineering()`），二次项与零倍率在那里拒绝。
 */
function rawValue(value: unknown, point: PropertyConfiguration): PlcScalar {
  if (typeof value === 'boolean' || typeof value === 'string') return value
  return removeEngineering(value, point)
}

/** 回执比较：保真数字标记、`bigint` 与普通标量都按可读原文比较。 */
export function equivalent(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (typeof left === 'number' && typeof right === 'number') return left === right
  const leftText = comparisonText(left)
  const rightText = comparisonText(right)
  return leftText !== undefined && rightText !== undefined && leftText === rightText
}

function comparisonText(value: unknown): string | undefined {
  const token = jsonTokenText(value)
  if (token !== undefined) return token
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (value === null) return 'null'
  if (value instanceof Uint8Array) return [...value].join(',')
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return undefined
    }
  }
  return undefined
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
