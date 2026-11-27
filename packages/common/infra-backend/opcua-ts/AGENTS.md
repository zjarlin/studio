# opcua-ts Agent 使用指南

`@zjarlin/opcua-ts` 是 OPC UA 订阅型设备协议实现，与 `packages/common/infra-backend/mqtt-ts` 平行，
两者都单向依赖 `@zjarlin/device-client-ts` 的通用契约与运行时。

## 职责边界

- `shared/`：连接串与安全参数解析、NodeId/值转换的纯函数，浏览器可导入，不碰 node-opcua。
- `backend/`：OPC UA 会话（`OpcUaSession`）、客户端工厂（`createOpcUaDeviceClient`）、
  证书信任列表落地（`opcua-certificates.ts`）与订阅管理层（`opcua-subscription.ts`），
  Node/Bun 进程导入。阶段 1 实现 READ / WRITE；阶段 2 增加 INVOKE（OPC UA Call Service）
  与 cert:// 信任列表；阶段 3 增加 OBSERVE（Value MonitoredItem + 推送缓存）与
  EVENTS（EventNotifier + EventFilter）。
- 通用契约（DeviceSession 等）与连接运行时不在这里，来自 device-client-ts。

## 关键约束（Bun / bun build --compile 实测）

- **只 import 细粒度包**（node-opcua-client / node-opcua-nodeid / node-opcua-variant /
  node-opcua-data-value / node-opcua-certificate-manager）。禁止 import umbrella `node-opcua`：
  它顶层执行 `findPackageRoot(import.meta.dirname)`，编译后虚拟路径无 package.json，导入即崩。
- **端点/策略精确匹配必须自己做**：`endpointMustExist:true` 在编译产物里会误报
  `End point must exist`。本包设 `false` 后在 `OpcUaSession.connect()` 里用 `getEndpoints()`
  按 policy + mode 比对，找不到就抛错，绝不降级到 None 明文链路。
- **write 的 value 必须是 `new DataValue({ value: new Variant(opts) })`**：直接传普通对象
  会在 Bun 严格模式下抛 `Attempted to assign to readonly property`。
- **证书目录 `rootFolder` 必须是真实绝对路径**，不能是编译虚拟路径（否则 mkdir EPERM）。
  node-opcua 的 `OPCUACertificateManager` 会自动生成客户端证书，所以签名策略不强制
  `client-keystore`（与 Milo 不同）。阶段 2：配置了 `trust-certificates`（`cert://` 引用）时，
  `preparePki()` 把 PEM 写进 `<root>/trusted/certs` 并关闭自动接受——服务端证书不在列表就建链失败；
  `client-keystore`（cert://）里的 CERTIFICATE + PRIVATE KEY 写进 `own/`。未配置信任证书时
  沿用阶段 1 的自动接受（兼容已验证的 PoC，仅测试环境安全），`trust-all` 显式保留自动接受。
- **证书字节来自宿主注入的 `OpcUaCertificateStore`**（本包只定义端口，不依赖 platform-db）。
  未注入 store 却用了 `cert://` 引用 → 建链前明确报错，绝不降级。
- node-opcua 的 optional 依赖 `proper-lockfile` 需要显式安装，否则 bun build 编译期 resolve 失败。

## 订阅语义（阶段 3）

- **一个会话一个 `OpcUaSubscriptionManager`，250ms 发布周期**（对齐 Kotlin `NodeSubscriptions`）。
  所有 Value / EventNotifier 监控项挂同一个 `ClientSubscription`，`OpcUaSession.close()` 里
  先 `dispose()`（terminate 整个 subscription）再关 session，避免监控项泄漏到旧会话。
- **OBSERVE 不改方法集**：`subscribe(addresses)` 建 Value 监控项并按地址去重，变化写会话内缓存；
  `read()` 命中缓存即返回，未命中（首帧/新点位）才直读并 `put()` 回填。缓存只在会话生命周期内有效。
  事件回调是 `on('changed', DataValue)`，归一走 `dataValueToReading()`（与直读同口径）。
- **EVENTS 是独立可选能力**：`OpcUaSession` 实现 `DeviceEventSource.subscribeEvents()`
  （独立接口，不进 DeviceSession 最小集），用 `constructEventFilter(fields)` 建 EventFilter，
  `attributeId: AttributeIds.EventNotifier`，事件回调是 `on('changed', Variant[])`（**不是** `on('event')`），
  按字段名顺序 `neutralValue` 映射成 Record。返回的取消函数 terminate 单个监控项，不影响 OBSERVE。
- `createOpcUaDeviceClient()` 标 `supportsInvoke/supportsObserve/supportsEvents: true`；
  descriptor 声明 READ/WRITE/INVOKE/OBSERVE/EVENTS。

## 不能做的事

- 不要在通用包 device-client-ts 里塞 OPC UA 专属语义（端点匹配、安全策略、NodeId）。
- 不要把 EVENTS/INVOKE 塞进 DeviceSession 最小集：它们是独立可选接口 + 类型守卫
  （supportsEvents / supportsInvoke），不支持的协议不应被迫实现空方法。
- 事件订阅的断线自愈依赖 worker 的退避重连（collection-worker 的 `pollEventBinding`）；
  会话断开时 node-opcua 会 terminate 监控项，但本地 `isConnected()` 只看标志位——
  彻底的自愈重建需后续在 runtime 层做会话活性探测，本阶段不伪造该能力。
