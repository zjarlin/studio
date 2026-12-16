# mqtt-ts Agent 使用指南

`@zjarlin/mqtt-ts` 是 MQTT 设备协议抽象，与 `packages/common/infra-backend/plc4x-ts` 同属协议层：
后者管一问一答的寄存器协议（Modbus / S7 / MC / FINS），本包管订阅型协议中的
MQTT。订阅型客户端的通用契约与连接运行时在 `@zjarlin/device-client-ts`，本包
单向依赖它并原样重导出契约符号（消费方 import 路径不变）；OPC UA 由
`@zjarlin/opcua-ts` 按同一契约实现，不经过本包。

## 职责边界

- 本包只有 Node 两半：`shared/`（纯类型、纯函数，浏览器也能 import）与
  `backend/`（mqtt.js 会话、客户端、连接运行时）。没有前端半边，不提供 Vue 组件或页面。
- 不做业务：不认识设备表、装配配置、租户、采集计划、告警规则。连接信息通过
  `DeviceConnectionLike` 这个最小结构传入，`ConnectionConfiguration` 只存在于业务包。
- 不做调度：什么时候读、读哪些点位由调用方决定；本包只负责一次订阅/读/写能否成功。
- 不做持久化：样本交给调用方落库；`DeviceReading.quality` 用平台同口径字符串，
  但「协议样本 → 平台 `PropertySample`」的适配留在业务包，本包不反向依赖 `biz`。

## 真实依赖入口

- `./shared`：类型与纯函数。`DeviceClient` / `DeviceSession` / `DeviceConnectionLike` /
  `DeviceReading` 由 `@zjarlin/device-client-ts` 定义，本包仅重导出；MQTT 专有的
  主题地址、报文收件箱与事件解码在 `topic-address.ts`、`message-inbox.ts`、
  `event-data.ts`、`broker-settings.ts`。
- `./backend` 里的 `mqtt-event-subscription.ts` 把主题报文变成 `DeviceEvent`：
  `address` 是主题过滤器，`fields` 是 JSON 顶层字段名或以 `/` 开头的 RFC 6901
  路径（空数组表示整条对象）。顶层名与等价指针按首次出现去重；父路径与子路径
  同时出现按配置错误拒绝。数组按规范十进制下标投影，稀疏下标保留位置、缺口序列化
  为 `null`；数组上的非下标 token（如 `length`）不产生字段。`~0` / `~1` 转义按
  RFC 6901 解码，`__proto__` 等键只写自有字段，不能改写原型。retained 报文跳过；
  坏 JSON / 非对象 / 空报文 / 非法 UTF-8 只丢当前帧；通用
  `DeviceEventSubscription.onDiscard` 与低层 `MqttEventSubscriptionOptions.onDiscard`
  都能报告丢弃原因，回调抛错也不能中断订阅。19 位整数原文经 `@zjarlin/json-kit/shared`
  的旁表保留，字段投影时 `copyIntegerText()` 随标量槽位复制；选择父对象或父数组时
  复用解析子树，内部整数原文同样保留。
- MQTT 没有协议事件类型维度；`DeviceEventSubscription.eventTypes` 非空时按永久配置错误
  在建订前拒绝，不能忽略后继续交付全部主题事件。
- 报文按 UTF-8 严格解码：事件与点位读取都拒绝非法字节，不能靠 `U+FFFD` 替换后
  继续当合法 JSON。事件路径返回 `undefined` 丢弃当前帧；点位读取路径返回
  `INVALID_VALUE`，错误文案仍为「MQTT 报文不是有效 JSON」。点位值是 19 位整数时，
  `valueAt()` 用 `@zjarlin/json-kit/shared` 的标量标记保留原文，工程换算与
  `JSON.stringify()` 落库不会先经过舍入后的 `number`。
- `./backend`（等同包根）：`MqttSession` / `createMqttDeviceClient`，以及从通用包重导出的
  `DeviceClientRuntime`。这一半依赖 `mqtt`，只能由 Node/Bun 进程导入，浏览器产物不得引用。

## 不能做的事

- 不要在业务包里再写一份 MQTT 连接串、主题指针、主题过滤器匹配或报文质量语义；
  本包是唯一实现。`topicMatches()` 按 MQTT 的层级规则匹配：`+` 恰配一层，
  `#` 只能是末尾并匹配零到多层。同一连接上的多个消费者必须各自过滤，不能把
  别的主题的报文当成自己的数据。
- 不要绕过 `frames().ready`：SUBSCRIBE 被 Broker 接受之前到达的帧不能交付，
  否则被拒绝的建订会先写事件、后报失败。队列积压要提升为会话失效
  （`isConnected() === false`），让运行时重建连接，不能留下静默停摆的订阅。
  AbortSignal 取消要与 SUBACK 竞速，迟到的 SUBACK 不得把主题重新标成已订阅；
  `client.end()` 的迟到回调同样有停机上限，不能挂住运行时 `dispose()`。
- 不要把 `shared/` 改成依赖 `mqtt` 或 `node:*`；它是浏览器可导入的纯半边。
- 不要在本包里 import `@zjarlin/iot-assembly-ui` 或其它 `biz` 包；依赖方向是 `biz → common`。
- 不要让消费方把平台样本类型传进来；适配发生在业务侧的 `sample-conversion.ts`。
