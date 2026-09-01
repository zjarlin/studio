package site.addzero.platform.crud

import site.addzero.platform.core.PageResult

/**
 * 通用实体 Service。
 *
 * 方法命名遵循 MyBatis-Plus IService 约定；查询条件仍使用平台元数据参数。
 */
interface IService<E : Any> {
    suspend fun save(entity: E): E

    suspend fun saveOrUpdate(entity: E): E

    suspend fun updateById(entity: E): Int

    suspend fun removeById(id: Long): Boolean

    suspend fun removeByIds(ids: Collection<Long>): Boolean

    suspend fun getById(id: Long): E?

    suspend fun list(): List<E> = list(emptyMap())

    suspend fun list(conditions: Map<String, List<String>>): List<E>

    suspend fun list(entity: E?): List<E>

    suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E>
}
