# 校验目录

声明校验 LSI 以及运行时规则元数据 SPI。

Kotlin 校验源码渲染、`ServiceLoader` 目录聚合器以及重复/参数校验已随生成链一并退役：
运行时只有 `StandardLowcodeValidationRuleExecutor` 消费这些声明。
