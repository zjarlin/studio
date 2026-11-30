/**
 * OPC UA 设备会话：实现通用 DeviceSession 最小集（connect / subscribe / read /
 * write / isConnected / close）。
 *
 * 只 import 细粒度包（node-opcua-client / node-opcua-nodeid / node-opcua-certificate-manager
 * 等），不 import umbrella `node-opcua`——后者在模块顶层执行 findPackageRoot(import.meta.dirname)，
 * bun build --compile 后 import.meta.dirname 是虚拟路径，导入即崩溃。
 *
 * 端点/策略精确匹配在这里保证：node-opcua 客户端的 endpointMustExist 在编译产物里失效，
 * 因此设 false 后自己按 policy + mode 匹配，找不到就抛错，绝不降级到 None。
 */
import type {
  DeviceSession,
  DeviceReading,
  DeviceConnectionLike,
  DeviceInvokable,
  DeviceInvocation,
  DeviceInvocationResult,
} from '@zjarlin/device-client-ts/shared'
import { OPCUAClient, AttributeIds, TimestampsToReturn, StatusCodes, MessageSecurityMode } from 'node-opcua-client'
import type { ClientSession } from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import { Variant } from 'node-opcua-variant'
import { DataValue } from 'node-opcua-data-value'
import { OPCUACertificateManager } from 'node-opcua-certificate-manager'
import { parseOpcUaConnection, POLICY_URIS, type OpcUaSecuritySettings } from '../shared/security-settings.ts'
import { neutralValue, variantOptionsFor, argumentVariantOptions, type NodeValue } from '../shared/node-values.ts'
import type { OpcUaCertificateStore } from '../shared/certificate-store.ts'
import { preparePki } from './opcua-certificates.ts'

function statusText(status: { toString(): string } | undefined): string {
  return status?.toString() ?? 'OK'
}

export class OpcUaSession implements DeviceSession, DeviceInvokable {
  private client: OPCUAClient | undefined
  private session: ClientSession | undefined
  private readonly settings: OpcUaSecuritySettings
  private connected = false
  private closed = false

  constructor(
    private readonly connection: DeviceConnectionLike,
    _timeoutMs: number,
    private readonly certificateStore?: OpcUaCertificateStore,
  ) {
    // 超时已在 parseOpcUaConnection 里按 connection.timeoutMillis 算好。
    this.settings = parseOpcUaConnection(connection.connectionString, connection.timeoutMillis)
  }

  async connect(): Promise<void> {
    if (this.connected && this.session !== undefined) return
    if (this.closed) throw new Error('设备会话已关闭')

    const s = this.settings
    const wantedMode = s.mode === 'None'
      ? MessageSecurityMode.None
      : s.mode === 'Sign'
        ? MessageSecurityMode.Sign
        : MessageSecurityMode.SignAndEncrypt
    // 阶段 2：把 cert:// 信任证书/客户端证书兑现到会话 PKI 目录；未配置时沿用阶段 1
    // 的自动接受行为。证书加载失败必须在建链前抛出，绝不降级成不校验的明文链路。
    const pki = await preparePki(s, this.certificateStore, ephemeralPki)
    const clientOptions: Record<string, unknown> = {
      // 编译产物里 endpointMustExist:true 会报 End point must exist，故设 false 自行匹配。
      endpointMustExist: false,
      securityPolicy: POLICY_URIS[s.policy],
      securityMode: wantedMode,
      requestedSessionTimeout: s.timeoutMillis,
      connectionStrategy: { maxRetry: 0 },
      clientCertificateManager: new OPCUACertificateManager({
        rootFolder: pki.rootFolder,
        automaticallyAcceptUnknownCertificate: pki.automaticallyAccept,
      }),
    }
    if (s.username !== undefined) {
      // 用户名身份在 createSession 时给出；PoC 发现未配置用户的 Server 会 BadUserAccessDenied。
      clientOptions.defaultIdentity = { userName: s.username, password: s.password ?? '' }
    }

    const client = OPCUAClient.create(clientOptions as never)
    this.client = client
    try {
      await client.connect(s.endpointUrl)
      await this.assertEndpointMatches(s, wantedMode)
      this.session = await client.createSession()
      this.connected = true
    } catch (error) {
      await client.disconnect().catch(() => undefined)
      this.client = undefined
      throw error
    }
  }

  /**
   * 端点精确匹配（PoC 门禁3）：拿 getEndpoints 结果与配置的 policy/mode 比对，
   * 找不到就抛错，绝不因为找不到而降级到 None 明文链路。
   */
  private async assertEndpointMatches(s: OpcUaSecuritySettings, wantedMode: number): Promise<void> {
    const client = this.client
    if (client === undefined) return
    const endpoints = await client.getEndpoints()
    const matched = endpoints.some(
      (e) => e.securityPolicyUri === POLICY_URIS[s.policy] && e.securityMode === wantedMode,
    )
    if (!matched) {
      const available = endpoints
        .map((e) => `${e.securityPolicyUri}/${MessageSecurityMode[e.securityMode ?? 0]}`)
        .join(', ') || '无'
      throw new Error(
        `OPC UA 服务器未提供 ${s.policy}/${s.mode} 端点（可用：${available}）；不会自动降级`,
      )
    }
  }

  /** subscribe 在 OPC UA 阶段 1 是空操作：采集周期由 worker 驱动，read 走会话直读。 */
  async subscribe(_addresses: readonly string[]): Promise<void> {
    if (!this.connected || this.session === undefined) throw new Error('OPC UA 会话尚未连接')
  }

  /** 批量读：返回顺序与入参一致；每个失败点单独产出错误样本，不让一处坏点拖垮整批。 */
  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    const session = this.requireSession()
    if (addresses.length === 0) return []
    const nodes = addresses.map((address) => ({
      nodeId: resolveNodeId(address),
      attributeId: AttributeIds.Value,
    }))
    const values = await session.read(nodes, TimestampsToReturn.Both)
    return addresses.map((address, index) => {
      const dv = values[index]
      if (dv === undefined) {
        return { value: null, rawValue: null, quality: 'NO_DATA', error: '读取未返回数据值' }
      }
      const quality = statusText(dv.statusCode)
      if (dv.statusCode?.value !== StatusCodes.Good.value && quality !== 'OK' && quality !== 'Good (0x00000000)') {
        return { value: null, rawValue: null, quality, error: `读取失败：${quality}` }
      }
      const sourceTimestamp = dv.sourceTimestamp?.getTime()
      return {
        value: neutralValue(dv.value?.value),
        rawValue: dv.value?.value,
        quality: 'OK',
        ...(sourceTimestamp === undefined ? {} : { sourceTimeMillis: sourceTimestamp }),
      }
    })
  }

  /** 写入：先读原值推断节点类型（照 Kotlin NodeValues.asNative），再按 DataValue 正确形态写入。 */
  async write(address: string, value: unknown): Promise<void> {
    const session = this.requireSession()
    const nodeId = resolveNodeId(address)
    const previous = await session.read({ nodeId, attributeId: AttributeIds.Value }, TimestampsToReturn.Neither)
    const prevValue = previous.value
    const asPrevious: NodeValue | undefined = prevValue === undefined ? undefined : {
      dataType: prevValue.dataType,
      value: prevValue.value,
      array: prevValue.arrayType !== undefined && prevValue.arrayType !== 0,
    }
    const opts = variantOptionsFor(value, asPrevious)
    const status = await session.write({
      nodeId,
      attributeId: AttributeIds.Value,
      // PoC 门禁：write 的 value 必须是 DataValue 实例，直接传普通对象会在 Bun 严格模式下抛 readonly。
      value: new DataValue({ value: new Variant(opts) }),
    })
    const text = statusText(status)
    if (status?.value !== StatusCodes.Good.value && text !== 'OK' && text !== 'Good (0x00000000)') {
      throw new Error(`OPC UA 写入失败：${text}`)
    }
  }

  /**
   * 方法调用（OPC UA Call Service）。对应 Kotlin `NodeDeviceSession.invoke`：
   * 按 objectAddress / methodAddress 解析 NodeId，逐个把入参推成 Variant，
   * 一次 call 拿回结果；每个入参的结果码也要检查，不能只看整体 statusCode。
   */
  async invoke(request: DeviceInvocation): Promise<DeviceInvocationResult> {
    const session = this.requireSession()
    if (request.objectAddress.trim() === '' || request.methodAddress.trim() === '') {
      throw new Error('OPC UA 方法调用缺少 objectAddress 或 methodAddress')
    }
    const result = await session.call({
      objectId: resolveNodeId(request.objectAddress),
      methodId: resolveNodeId(request.methodAddress),
      inputArguments: request.arguments.map((arg) => new Variant(argumentVariantOptions(arg))),
    })
    const status = statusText(result.statusCode)
    if (result.statusCode?.value !== StatusCodes.Good.value && status !== 'OK' && status !== 'Good (0x00000000)') {
      throw new Error(`OPC UA 方法调用失败：${status}`)
    }
    // 入参逐个结果码：任一个非 Good 就报出下标与原因，避免「整体成功但参数被拒」被吞掉。
    const badIndex = result.inputArgumentResults?.findIndex(
      (code) => code !== undefined && code.value !== StatusCodes.Good.value,
    )
    if (badIndex !== undefined && badIndex >= 0) {
      const code = result.inputArgumentResults![badIndex]!
      throw new Error(`OPC UA 方法第 ${badIndex} 个入参未被接受：${statusText(code)}`)
    }
    return {
      quality: 'OK',
      outputs: (result.outputArguments ?? []).map((variant) => neutralValue(variant?.value)),
    }
  }

  isConnected(): boolean {
    return this.connected && !this.closed
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.connected = false
    await this.session?.close().catch(() => undefined)
    await this.client?.disconnect().catch(() => undefined)
    this.session = undefined
    this.client = undefined
  }

  private requireSession(): ClientSession {
    if (this.closed || this.session === undefined) throw new Error('设备会话已关闭')
    return this.session
  }
}

/** 未显式配置证书目录时的临时 PKI 路径：由调用方/环境提供，避免写死在编译虚拟路径。 */
function ephemeralPki(): string {
  const base = process.env.OPCUA_PKI_DIR ?? process.env.TMPDIR ?? process.env.TEMP
  if (base === undefined || base === '') {
    throw new Error('未配置 client-keystore，且环境没有 TMPDIR/TEMP/OPCUA_PKI_DIR 可用作临时证书目录')
  }
  return `${base.replace(/[\\/]$/, '')}/opcua-device-client-pki`
}
