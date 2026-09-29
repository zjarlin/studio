package site.addzero.platform.lowcode

import site.addzero.platform.crud.entity.service.CrudOperations
import kotlin.reflect.KClass

/** 向 OpenAPI、Studio 和动态路由暴露低代码契约。 */
interface LowcodeContractProvider {
    val contract: LowcodeRestContract

    val contracts: List<LowcodeRestContract>
        get() = listOf(contract)
}

/** 为生成 Controller 提供实体类型、CRUD、树与契约能力。 */
interface IService<E : Any> : CrudOperations<E>, LowcodeContractProvider {
    val entityClass: KClass<E>
}
