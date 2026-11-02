# 设备装配与执行：Agent 使用指南

## 边界与依赖

依赖 `//studio/lib/biz/iot/device-runtime`，使用 `site.addzero.iot.runtime` 公共类型。库依赖中性 DeviceClient 和标准物模型；不负责数据库、HTTP、权限、周期任务或租户。宿主负责鉴权、保存配置、固定模型版本、持久化采样及操作结果。

## 使用步骤

`DeviceCollectionRuntime` 是宿主轮询采集生命周期 SPI，`DevicePushRuntime` 是推送/订阅型接入 SPI
（例如 MQTT 常驻订阅）。两者分开，使推送接入不依赖轮询采集开关。业务实现负责采集、持久化和取消清理，
Ktor 启动器只依赖对应接口并负责启动、重试和取消。实现使用 `@Single` 后由 Koin 自动绑定，
不在本库增加数据库、周期调度或具体业务模块依赖。

1. 构建 `DeviceConfiguration`，包含已确定的基础模型、组件实例、连接和属性／动作／事件绑定。
2. 调用 `DevicePlans.compile(configuration)` 校验装配，得到不可变执行计划。
3. 宿主创建并持有 `DeviceConnections(client)`，通过 `DeviceExecutions(plan, connections)` 读取、写入、执行动作及消费事件。
4. 停止消费者后关闭连接池。切换配置创建新计划，已开始的操作继续携带原计划标识，宿主不得把结果归入新配置。

## 关键约束

- 组件键／实例键和属性实例 ID 必须稳定；属性历史使用实例 ID，不能只靠显示名称或协议地址。
- 标定用于读取时 `quadratic * raw^2 + raw * scale + offset`，旧数据 `quadratic=0` 时等价线性换算。写入当前只支持 `quadratic=0` 的线性逆变换，零倍率不可写，可写点配置非零二次项必须在保存前拒绝。
- 动作仅支持显式原生调用或类型化写入、等待反馈、延迟步骤；不执行任意脚本。
- 动作逐步返回状态，部分完成没有自动回滚。未知写入结果不重发，幂等键及操作审计归宿主。
- 轮询条件事件只在已建立有效基线后的条件触发边沿发送；坏质量中断基线，不补零或生成恢复后的假事件。

## 验证

宿主根目录执行 `./studio/kotlin test -m device-runtime`。真实 SDK 通信由独立部署的 ProtoForge 及协议驱动测试验证；本库不承诺自身测试证明数据库或前端闭环。

- 配置切换须先取消旧执行协程，再调用 `connections.retain(liveConnections)` 释放不再引用的会话；相同设置的共享连接保持打开。

消息驱动协议使用 DeviceExecutions.observe(connectionId) 逐报文返回样本，应用按驱动目录 subscriptionBased 选择订阅或定时读取；读取与订阅共用类型校验及缩放逻辑。DeviceWriteResult.state 区分 SUCCEEDED、PUBLISHED、UNKNOWN、FAILED。仅协议发布确认的 WRITE 步骤继续执行，最终无相同属性的有效 WAIT 反馈时返回 PUBLISHED，不能报告设备已执行。
