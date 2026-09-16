package site.addzero.biz.iot.device
import site.addzero.iot.driver.*
import site.addzero.biz.iot.assembly.requireAssemblyOwnership


import site.addzero.biz.iot.device.generated.entity.*
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded

/** 校验 IoT 设备写操作。 */
interface IotDeviceMutationValidator {
    fun validateNameUniqueInCategories(device: IotDevice)
}

/** 基于 Jimmer 校验 IoT 设备写操作。 */
@Single
class IotDeviceMutationValidatorImpl(
    private val sqlClient: KSqlClient,
) : IotDeviceMutationValidator {
    override fun validateNameUniqueInCategories(device: IotDevice) {
        val currentId = device.loaded("id", IotDevice::id)
        val submittedCategoryIds = device.loadedCategoryIdsOrNull()
        val currentDevice = loadCurrentDeviceIfNecessary(currentId, device, submittedCategoryIds)
        val name = device.loaded("name", IotDevice::name) ?: currentDevice?.name ?: return
        if (name.isBlank()) {
            return
        }
        val categoryIds = (submittedCategoryIds ?: currentDevice?.categories?.map(IotDeviceCategory::id))
            .orEmpty()
            .distinct()
        if (categoryIds.isEmpty()) {
            return
        }
        val duplicated = sqlClient.createQuery(IotDevice::class) {
            where(table.name eq name)
            where(table.categories { id valueIn categoryIds })
            currentId?.let { id -> where(table.id ne id) }
            select(table.id)
        }.limit(1).execute().isNotEmpty()
        if (duplicated) {
            throw ValidationException("同一设备类型下设备名称不能重复：${name.trim()}")
        }
    }

    private fun loadCurrentDeviceIfNecessary(
        currentId: Long?,
        device: IotDevice,
        submittedCategoryIds: List<Long>?,
    ): IotDevice? {
        if (currentId == null) {
            return null
        }
        val needsName = !ImmutableObjects.isLoaded(device, "name")
        val needsCategoryIds = submittedCategoryIds == null
        if (!needsName && !needsCategoryIds) {
            return null
        }
        return sqlClient.createQuery(IotDevice::class) {
            where(table.id eq currentId)
            select(table.fetch(DEVICE_NAME_CATEGORIES_FETCHER))
        }.execute().firstOrNull()
    }
}

/** 把设备业务校验接入生成的低代码 CRUD。 */
@Single
class IotDeviceCrudMutationImpl(
    private val validator: IotDeviceMutationValidator,
) : CrudMutationSpi<IotDevice> {
    override val entityClass = IotDevice::class

    override fun beforeCreate(entity: IotDevice) {
        requireAssemblyOwnership(entity, "product")
        validator.validateNameUniqueInCategories(entity)
    }

    override fun beforeUpsert(entity: IotDevice) {
        requireAssemblyOwnership(entity, "product")
        validator.validateNameUniqueInCategories(entity)
    }

    override fun beforeUpdate(entity: IotDevice) {
        requireAssemblyOwnership(entity, "product")
        validator.validateNameUniqueInCategories(entity)
    }
}

private fun IotDevice.loadedCategoryIdsOrNull(): List<Long>? {
    if (ImmutableObjects.isLoaded(this, "categories")) {
        return categories.mapNotNull { category -> category.loaded("id", IotDeviceCategory::id) }
    }
    return null
}

private val DEVICE_NAME_CATEGORIES_FETCHER: Fetcher<IotDevice> = newFetcher(IotDevice::class).by {
    name()
    categories()
}
