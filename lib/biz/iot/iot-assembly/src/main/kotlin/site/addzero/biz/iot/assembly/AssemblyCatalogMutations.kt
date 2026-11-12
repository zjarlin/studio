package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.crud.entity.service.CrudMutationSpi

@Single
internal class ProductCatalogMutation : CrudMutationSpi<IotProduct> {
    override val entityClass = IotProduct::class
    override fun beforeCreate(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
    override fun beforeUpdate(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
    override fun beforeUpsert(entity: IotProduct) = requireAssemblyOwnership(entity, "devices")
}
