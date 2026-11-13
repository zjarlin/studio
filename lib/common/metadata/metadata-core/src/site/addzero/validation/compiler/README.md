# Validation 值类型（LSI）

跨 JVM 与 Wasm 共用的校验规则结构（`LsiValidationRule` / `LsiValidationPredicate` …）与确定性校验逻辑。

Kotlin 校验扩展源码生成器、`ServiceLoader` 规则目录聚合与参数重复校验已随生成链退役删除；
运行时只有 `lowcode-runtime` 的 `StandardLowcodeValidationRuleExecutor` 消费这些声明。
