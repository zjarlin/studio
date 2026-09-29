package site.addzero.platform.crud.entity.service

import site.addzero.platform.core.PageResult

/** 可安全提供给导出等只读扩展的分页查询能力。 */
fun interface CrudPageQuery<E : Any> {
    suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E>
}
