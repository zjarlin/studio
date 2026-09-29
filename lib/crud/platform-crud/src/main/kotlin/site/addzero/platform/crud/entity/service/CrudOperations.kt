package site.addzero.platform.crud.entity.service

import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.tree.model.CrudTreeBreadcrumb
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand

interface CrudOperations<E : Any> : CrudService<E>, CrudPageQuery<E> {
    suspend fun create(entity: E): E

    suspend fun upsert(entity: E): E

    suspend fun update(entity: E): Int

    suspend fun delete(id: Long): Boolean

    suspend fun deleteList(ids: List<Long>): Boolean

    suspend fun findById(id: Long): E?

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E>

    suspend fun simpleList(): List<E> = simpleList(emptyMap())

    suspend fun simpleList(conditions: Map<String, List<String>>): List<E>

    suspend fun listByCondition(condition: E?): List<E>

    override suspend fun save(entity: E): E = create(entity)

    override suspend fun saveOrUpdate(entity: E): E = upsert(entity)

    override suspend fun updateById(entity: E): Int = update(entity)

    override suspend fun removeById(id: Long): Boolean = delete(id)

    override suspend fun removeByIds(ids: Collection<Long>): Boolean = deleteList(ids.toList())

    override suspend fun getById(id: Long): E? = findById(id)

    override suspend fun list(): List<E> = simpleList()

    override suspend fun list(conditions: Map<String, List<String>>): List<E> = simpleList(conditions)

    override suspend fun list(entity: E?): List<E> = listByCondition(entity)

    suspend fun tree(keyword: String?): List<E> =
        throw UnsupportedOperationException("当前实体未启用树形查询")

    suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> =
        throw UnsupportedOperationException("当前实体未启用树形面包屑")

    suspend fun move(command: CrudTreeMoveCommand): Boolean =
        throw UnsupportedOperationException("当前实体未启用树形移动")

    suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean =
        throw UnsupportedOperationException("当前实体未启用树形父级变更")
}
