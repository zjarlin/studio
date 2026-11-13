package site.addzero.validation

/**
 * 校验规则元数据的提供端契约。
 *
 * 运行时由依赖注入按需收集（`LowcodeValidationRuleExecutor`），不再走 `ServiceLoader`：
 * 规则与执行器必须成对注册，单独声明元数据而没有对应谓词执行器只会在运行时报错。
 */
fun interface ValidationRuleMetadataProvider {
    fun metadata(): Collection<LsiValidationRuleMetadata>
}
