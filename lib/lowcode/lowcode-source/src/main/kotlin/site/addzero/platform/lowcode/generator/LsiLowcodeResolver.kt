package site.addzero.platform.lowcode.generator

/**
 * 宿主自省 LSI 时使用的只读解析入口。
 *
 * 生成期由 KSP 使用完整源码生成器；运行/自省期只需要把数据库中
 * 已固化的模型、路由绑定与 DTO 定义补齐为完整结构，因此这里只保留
 * 解析能力，不引入任何源码生成器。
 */
object LsiLowcodeResolver {
    /** 用模型快照补全路由绑定中的实体类型、属性、查询与 DTO 引用。 */
    fun resolveRouteBindings(
        bindings: Collection<LowcodeRouteBinding>,
        models: Collection<LowcodeModelMeta> = emptyList(),
        modelsRequiringRoutes: Collection<LowcodeModelMeta> = emptyList(),
        dtoDefinitions: Collection<LsiLowcodeDtoDefinition> = emptyList(),
    ): List<LowcodeRouteBinding> =
        LowcodeRouteCompiler.resolveBindings(bindings, models, modelsRequiringRoutes, dtoDefinitions)

    /** 用模型与 DTO 快照补全契约引用的 DTO 结构。 */
    fun resolveContract(
        contract: LsiLowcodeContract,
        models: Collection<LowcodeModelMeta>,
        dtoDefinitions: Collection<LsiLowcodeDtoDefinition> = emptyList(),
    ): LsiLowcodeContract = contract.copy(
        dtoSchemas = contract.operations.resolveReferencedDtoSchemas(
            models = models,
            dtoDefinitions = dtoDefinitions,
            existingSchemas = contract.dtoSchemas,
        ),
    )
}
