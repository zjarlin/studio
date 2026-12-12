/**
 * 规则「设备动作」下发端口。
 *
 * 规则引擎命中后要写设备属性 / 调设备方法，但规则包不依赖 `iot-device` 包的后端
 * 实现（功能包互不依赖才能分别交付）。这里只定义请求/结果契约与一个 holder：
 *
 * - 引擎持有的是 {@link DefaultDeviceControlPort} 这个稳定单例；
 * - 宿主在装配阶段拿到设备操作服务后 `setDelegate()` 注入真实现；
 * - delegate 缺席时所有调用如实回 `NOT_CONFIGURED`，不伪造成功。
 *
 * 与 `DefaultNotifyChannelSender` 的 holder 手法同一理由：晚到的实现不能靠
 * `bindInstance` 替换绑定——消费者在 GRM_DB 绑定时已被 eager 实例化并冻住旧引用。
 */
import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'

/** 设备动作回执终态；与规则执行记录的 actionResults.state 同口径。 */
export type DeviceControlState =
  | 'SUCCEEDED'
  | 'FAILED'
  | 'TIMEOUT'
  | 'REJECTED'
  | 'NOT_CONFIGURED'

/** 一次规则触发的设备控制请求。 */
export interface DeviceControlRequest {
  /** 规则/设备归属租户；空值回退全局。 */
  readonly tenantId: string | null
  /** 目标设备标识；规则侧已把「留空=命中对象」解析成具体设备 id。 */
  readonly deviceId: string
  /** 子命令：`WRITE_PROPERTY` / `INVOKE_METHOD`。 */
  readonly command: string
  /** 属性标识（写属性）或方法标识（调方法）。 */
  readonly key: string
  /** 渲染后的写入值/入参。 */
  readonly value: unknown
  /** 目标不在线时是否拦截。 */
  readonly requireOnline: boolean
  /** 幂等键：规则 + episode + 动作 + 本轮求值批次唯一；仅用于同一请求重投去重。 */
  readonly requestKey: string
}

/** 设备动作回执；`externalRef` 存设备操作记录 id 便于追溯。 */
export interface DeviceControlResult {
  readonly state: DeviceControlState
  readonly message?: string
  readonly externalRef?: string | null
}

/** 真下发实现由宿主装配层提供；规则包只依赖这个接口面。 */
export interface DeviceControlPort {
  control(request: DeviceControlRequest): Promise<DeviceControlResult>
}

/**
 * holder 默认实现：未装配 delegate 时回 `NOT_CONFIGURED`。
 *
 * 标 `@Single` 便于容器按类 token 注入；它自身不依赖任何缺席端口，构造不会失败。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const DEFAULT_DEVICE_CONTROL_PORT: ServiceToken<DefaultDeviceControlPort> =
  Symbol.for('zjarlin.iot-alert.device-control-port') as ServiceToken<DefaultDeviceControlPort>

@Single(DEFAULT_DEVICE_CONTROL_PORT)
export class DefaultDeviceControlPort implements DeviceControlPort {
  private delegate: DeviceControlPort | null = null

  /** 宿主注入真下发实现；传 null 退回未装配行为。 */
  setDelegate(delegate: DeviceControlPort | null): void {
    this.delegate = delegate
  }

  async control(request: DeviceControlRequest): Promise<DeviceControlResult> {
    if (this.delegate !== null) return await this.delegate.control(request)
    return { state: 'NOT_CONFIGURED', message: '未装配设备动作网关，未执行' }
  }
}
