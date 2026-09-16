package site.addzero.biz.iot.assembly

import org.babyfish.jimmer.ImmutableObjects
import org.koin.core.annotation.Single
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.entity.service.CrudMutationSpi

/** 目录只编辑资产资料，产品归属必须经过装配事务。 */
internal fun requireAssemblyOwnership(entity: Any, association: String) {
    if (ImmutableObjects.isLoaded(entity, association)) {
        throw ValidationException("产品归属请在设备的模型与装配页修改")
    }
}

@Single
internal class ProductCatalogMutation : CrudMutationSpi<IotProduct> {
    override val entityClass = IotProduct::class
    override fun beforeCreate(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
    override fun beforeUpdate(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
    override fun beforeUpsert(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
}
