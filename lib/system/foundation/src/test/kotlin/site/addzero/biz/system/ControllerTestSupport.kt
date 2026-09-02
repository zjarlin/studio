package site.addzero.biz.system

import site.addzero.biz.system.config.generated.entity.SystemConfig
import site.addzero.biz.system.config.generated.service.SystemConfigService
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.dict.generated.entity.DictType
import site.addzero.biz.system.dict.generated.service.DictDataService
import site.addzero.biz.system.dict.generated.service.DictTypeService
import site.addzero.platform.core.PageResult
import site.addzero.platform.lowcode.IService
import kotlin.reflect.KClass

internal class TestSystemConfigService : TestFoundationCrudService<SystemConfig>(
    entityClass = SystemConfig::class,
    modelCode = "systemConfig",
), SystemConfigService

internal class TestDictDataService : TestFoundationCrudService<DictData>(
    entityClass = DictData::class,
    modelCode = "dictData",
), DictDataService

internal class TestDictTypeService : TestFoundationCrudService<DictType>(
    entityClass = DictType::class,
    modelCode = "dictType",
), DictTypeService

internal abstract class TestFoundationCrudService<E : Any>(
    override val entityClass: KClass<E>,
    modelCode: String,
) : IService<E> {
    override val contract = runtimeModelContract(modelCode)
    var pageNo: Int? = null
    var pageSize: Int? = null

    override suspend fun create(entity: E): E = entity

    override suspend fun upsert(entity: E): E = entity

    override suspend fun update(entity: E): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): E? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = emptyList()

    override suspend fun listByCondition(condition: E?): List<E> = emptyList()
}
