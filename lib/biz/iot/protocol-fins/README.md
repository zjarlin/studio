# FINS 设备读取

将 Omron FINS/TCP 与 FINS/UDP 的内存区域读取接入统一 `DeviceClient`，提供真实读取及轮询观察。

模块使用 Kotlin 与 JDK 通道实现有限的 FINS 读取能力。它不是第三方完整 FINS SDK，也不声明硬件或全部 FINS 命令合规。当前已调查的 JVM 候选没有满足完整读取和明确许可的可直接消费制品，因此按官方报文规范补充此独立模块；`omron-fins@0.5.0` 作为独立验证客户端，不进入 JVM 运行时。

消费方式为仓库依赖 `//studio/lib/biz/iot/protocol-fins`，尚未发布 Maven 制品。公共入口、配置、边界和验证命令见 [AGENTS.md](AGENTS.md)。
