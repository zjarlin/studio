# 校验规则目录

本模块定义语言无关的校验 LSI 与规则元数据 SPI（`ValidationRuleMetadataProvider`）。元数据提供端只声明规则，业务 DTO 不依赖具体 Web、序列化或持久化框架。

Kotlin 校验扩展源码生成器已随整套生成链退役删除；这里只保留运行时解释所需的规则声明，规则加载由
`lowcode-runtime` 的 `StandardLowcodeValidationRuleExecutor` 直接消费 `metadata()`。

默认提供 `notBlank`、`notEmpty`、`noBlankElements` 与 `maxLength` 四条纯值校验规则。扩展规则实现
`ValidationRuleMetadataProvider`（或直接提供 `LowcodeValidationRuleExecutor`），由依赖注入收集，不读 `META-INF/services`。
